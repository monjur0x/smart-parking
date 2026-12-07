/* Smart Parking Management System — application controller
 * Owns the in-memory state, authentication, routing actions and business workflows.
 * Depends on Data (data.js). Loaded as a classic script.
 */
(function () {
  'use strict';

  const App = {
    state: null,
    user: null,

    // ------------------------------------------------------------ lifecycle
    init() {
      this.state = Data.load();
      this.user = Data.getSessionUser(this.state);
      this.save();
      return this.state;
    },

    save() {
      // Periodic cleanup: release bookings whose start time passed without a
      // check-in so their slots become available again.
      Data.releaseExpiredBookings(this.state, Data.GRACE_MINUTES);
      Data.save(this.state);
    },

    resetDemo() {
      this.state = Data.reset();
      this.user = null;
      return this.state;
    },

    // ------------------------------------------------------------ auth
    currentUser() {
      return this.user;
    },

    is(role) {
      return Boolean(this.user && this.user.role === role);
    },

    can(roles) {
      return Boolean(this.user && roles.indexOf(this.user.role) >= 0);
    },

    isLoggedIn() {
      return Boolean(this.user);
    },

    login(email, password) {
      const user = Data.authenticate(this.state, email, password);
      if (!user) return { ok: false, error: 'Invalid email or password.' };
      this.user = user;
      Data.setSessionUserId(user.id);
      return { ok: true, user: user };
    },

    register(payload) {
      const result = Data.addUser(this.state, payload);
      if (!result.ok) return result;
      this.user = result.user;
      Data.setSessionUserId(result.user.id);
      this.save();
      return { ok: true, user: result.user };
    },

    logout() {
      this.user = null;
      Data.setSessionUserId(null);
    },

    updateProfile(patch) {
      if (!this.user) return { ok: false, error: 'Not signed in.' };
      const result = Data.updateUser(this.state, this.user.id, patch);
      if (result.ok) {
        this.user = result.user;
        this.save();
      }
      return result;
    },

    // ------------------------------------------------------------ users (admin)
    users() {
      return Data.listUsers(this.state);
    },

    addUser(payload) {
      const result = Data.addUser(this.state, payload);
      if (result.ok) this.save();
      return result;
    },

    setUserRole(id, role) {
      const result = Data.setUserRole(this.state, id, role);
      if (result.ok) this.save();
      return result;
    },

    setUserActive(id, active) {
      if (this.user && this.user.id === id && !active) {
        return { ok: false, error: 'You cannot deactivate your own account.' };
      }
      const result = Data.setUserActive(this.state, id, active);
      if (result.ok) this.save();
      return result;
    },

    // ------------------------------------------------------------ vehicles
    myVehicles() {
      return this.user ? Data.listVehicles(this.state, this.user.id) : [];
    },

    allVehicles() {
      return Data.listVehicles(this.state);
    },

    vehicle(id) {
      return Data.getVehicle(this.state, id);
    },

    addVehicle(payload) {
      if (!this.user) return { ok: false, error: 'Not signed in.' };
      const result = Data.addVehicle(this.state, {
        userId: this.user.id,
        plate: payload.plate,
        type: payload.type,
        ownerName: payload.ownerName,
        phone: payload.phone,
      });
      if (result.ok) this.save();
      return result;
    },

    updateVehicle(id, patch) {
      const vehicle = Data.getVehicle(this.state, id);
      if (!vehicle) return { ok: false, error: 'Vehicle not found.' };
      if (!this.can(['administrator']) && (!this.user || vehicle.userId !== this.user.id)) {
        return { ok: false, error: 'You can only edit your own vehicles.' };
      }
      const result = Data.updateVehicle(this.state, id, patch);
      if (result.ok) this.save();
      return result;
    },

    setVehicleActive(id, active) {
      const vehicle = Data.getVehicle(this.state, id);
      if (!vehicle) return { ok: false, error: 'Vehicle not found.' };
      if (!this.can(['administrator']) && (!this.user || vehicle.userId !== this.user.id)) {
        return { ok: false, error: 'You can only manage your own vehicles.' };
      }
      const result = Data.setVehicleActive(this.state, id, active);
      if (result.ok) this.save();
      return result;
    },

    // ------------------------------------------------------------ lots / zones / slots
    lots() {
      return Data.listLots(this.state);
    },

    lot(id) {
      return Data.getLot(this.state, id);
    },

    zones(lotId) {
      return Data.listZones(this.state, lotId);
    },

    zone(id) {
      return Data.getZone(this.state, id);
    },

    slots(filters) {
      return Data.listSlots(this.state, filters);
    },

    slot(id) {
      return Data.getSlot(this.state, id);
    },

    availabilitySummary() {
      return Data.availabilitySummary(this.state);
    },

    availableSlotsForWindow(lotId, zoneId, start, end) {
      const s = start ? new Date(start) : null;
      const e = end ? new Date(end) : null;
      const validStart = s && !isNaN(s.getTime()) ? s.toISOString() : null;
      const validEnd = e && !isNaN(e.getTime()) ? e.toISOString() : null;
      return Data.availableSlotsForWindow(this.state, lotId, zoneId, validStart, validEnd);
    },

    addLot(payload) {
      const result = Data.addLot(this.state, payload);
      if (result.ok) this.save();
      return result;
    },

    addZone(lotId, name) {
      const result = Data.addZone(this.state, lotId, name);
      if (result.ok) this.save();
      return result;
    },

    addSlots(payload) {
      const result = Data.addSlots(this.state, payload);
      if (result.ok) this.save();
      return result;
    },

    deleteLot(id) {
      const result = Data.deleteLot(this.state, id);
      if (result.ok) this.save();
      return result;
    },

    setSlotStatus(id, status) {
      if (!this.can(['attendant', 'administrator'])) {
        return { ok: false, error: 'Only attendants and administrators can change slot status.' };
      }
      const activeSession = this.state.sessions.some(function (s) { return s.slotId === id && !s.exitTime; });
      if (activeSession && status !== 'occupied') {
        return { ok: false, error: 'Check the vehicle out before changing this slot manually.' };
      }
      const result = Data.setSlotStatus(this.state, id, status);
      if (result.ok) this.save();
      return result;
    },

    // ------------------------------------------------------------ bookings
    myBookings() {
      return this.user ? Data.listBookings(this.state, this.user.id) : [];
    },

    allBookings() {
      return Data.listBookings(this.state);
    },

    booking(id) {
      return Data.getBooking(this.state, id);
    },

    bookingsForSlot(slotId) {
      return this.state.bookings
        .filter(function (b) { return b.slotId === slotId; })
        .sort(function (a, b) { return new Date(a.startTime) - new Date(b.startTime); });
    },

    book(payload) {
      if (!this.user) return { ok: false, error: 'Sign in to book a space.' };
      const result = Data.addBooking(this.state, {
        userId: this.user.id,
        vehicleId: payload.vehicleId,
        slotId: payload.slotId,
        startTime: payload.startTime,
        endTime: payload.endTime,
      });
      if (result.ok) this.save();
      return result;
    },

    modifyBooking(id, payload) {
      const booking = Data.getBooking(this.state, id);
      if (!booking) return { ok: false, error: 'Booking not found.' };
      if (!this.can(['administrator']) && (!this.user || booking.userId !== this.user.id)) {
        return { ok: false, error: 'You can only modify your own bookings.' };
      }
      const result = Data.modifyBooking(this.state, id, payload);
      if (result.ok) this.save();
      return result;
    },

    cancelBooking(id) {
      const booking = Data.getBooking(this.state, id);
      if (!booking) return { ok: false, error: 'Booking not found.' };
      if (!this.can(['administrator']) && (!this.user || booking.userId !== this.user.id)) {
        return { ok: false, error: 'You can only cancel your own bookings.' };
      }
      const result = Data.cancelBooking(this.state, id);
      if (result.ok) this.save();
      return result;
    },

    // ------------------------------------------------------------ sessions
    activeSessions() {
      return Data.listSessions(this.state, { status: 'active' });
    },

    sessionHistory(filters) {
      return Data.listSessions(this.state, filters || {});
    },

    session(id) {
      return Data.getSession(this.state, id);
    },

    checkIn(payload) {
      const vehicle = payload.plate
        ? Data.findVehicleByPlate(this.state, payload.plate)
        : Data.getVehicle(this.state, payload.vehicleId);
      if (!vehicle) return { ok: false, error: 'Unknown vehicle plate.' };
      const result = Data.checkIn(this.state, { vehicleId: vehicle.id, slotId: payload.slotId });
      if (result.ok) this.save();
      return result;
    },

    checkOut(id) {
      const result = Data.checkOut(this.state, id);
      if (result.ok) this.save();
      return result;
    },

    previewFee(id) {
      const session = Data.getSession(this.state, id);
      if (!session) return null;
      return Data.sessionFee(this.state, session, new Date().toISOString());
    },

    sessionMinutes(session) {
      if (!session) return 0;
      const end = session.exitTime || new Date().toISOString();
      return Math.max(0, (new Date(end) - new Date(session.entryTime)) / 60000);
    },

    paySession(id, method, token) {
      const session = Data.getSession(this.state, id);
      if (!session) return { ok: false, error: 'Session not found.' };
      if (session.paymentId) return { ok: false, error: 'This session is already paid.' };
      if (!Data.gatewayApproves(token)) {
        return { ok: false, error: 'Payment declined by the demo gateway (token starts with tok_decline_).' };
      }
      if (!session.exitTime) {
        const out = Data.checkOut(this.state, id);
        if (!out.ok) return out;
      }
      const result = Data.addPayment(this.state, {
        sessionId: id,
        method: method || 'cash',
        token: token,
      });
      if (result.ok) this.save();
      return result;
    },

    // ------------------------------------------------------------ tariffs / reports
    tariffs() {
      return Data.listTariffs(this.state);
    },

    setTariff(id, rate, grace) {
      const result = Data.updateTariff(this.state, id, rate, grace);
      if (result.ok) this.save();
      return result;
    },

    payments() {
      return Data.listPayments(this.state);
    },

    payment(id) {
      return Data.getPayment(this.state, id);
    },

    receipt(id) {
      return Data.receiptFor(this.state, id);
    },

    unpaidSessions() {
      return Data.unpaidCompletedSessions(this.state);
    },

    stats() {
      return Data.dashboardStats(this.state);
    },

    report() {
      return Data.report(this.state);
    },

    paymentsCsv() {
      return Data.paymentsCsv(this.state);
    },

    sessionsCsv() {
      return Data.sessionsCsv(this.state);
    },
  };

  window.App = App;
})();
