/* Smart Parking Management System — application controller
 * Owns the in-memory state, authentication, routing actions and business workflows.
 * Reads are synchronous against the hydrated snapshot; mutations go through Api
 * and replace the snapshot with the server's authoritative response.
 * Depends on Data (data.js) and Api (api.js). Loaded as a classic script.
 */
(function () {
  'use strict';

  // Convert a thrown API error into the { ok:false, error } shape the views use.
  function failure(error) {
    return { ok: false, error: (error && error.message) || 'Request failed.' };
  }

  const App = {
    state: null,
    user: null,

    // ------------------------------------------------------------ lifecycle
    async init() {
      const initial = await Api.getState();
      this.state = initial.state;
      this.user = null;
      if (Api.token()) {
        try {
          const me = await Api.me();
          this.state = me.state;
          this.user = me.user;
        } catch (e) {
          Api.setToken(null);
          this.user = null;
        }
      }
      return this.state;
    },

    // Kept for callers that still signal "something changed"; state is already
    // authoritative from the server, so there is nothing to persist here.
    save() {},

    async resetDemo() {
      try {
        const res = await Api.reset();
        this.state = res.state;
        this.user = null;
        Api.setToken(null);
        return { ok: true, state: res.state };
      } catch (e) {
        return failure(e);
      }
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

    async login(email, password) {
      try {
        const res = await Api.login(email, password);
        Api.setToken(res.token);
        this.state = res.state;
        this.user = res.user;
        return { ok: true, user: res.user };
      } catch (e) {
        return failure(e);
      }
    },

    async register(payload) {
      try {
        const res = await Api.register(payload);
        Api.setToken(res.token);
        this.state = res.state;
        this.user = res.user;
        return { ok: true, user: res.user };
      } catch (e) {
        return failure(e);
      }
    },

    logout() {
      const pending = Api.logout().catch(function () {});
      Api.setToken(null);
      this.user = null;
      return pending;
    },

    async updateProfile(patch) {
      if (!this.user) return { ok: false, error: 'Not signed in.' };
      try {
        const res = await Api.profile(patch);
        this.state = res.state;
        this.user = res.user;
        return { ok: true, user: res.user };
      } catch (e) {
        return failure(e);
      }
    },

    // ------------------------------------------------------------ users (admin)
    users() {
      return Data.listUsers(this.state);
    },

    async addUser(payload) {
      try {
        const res = await Api.addUser(payload);
        this.state = res.state;
        return { ok: true, user: res.user || null };
      } catch (e) {
        return failure(e);
      }
    },

    async setUserRole(id, role) {
      try {
        const res = await Api.setUserRole(id, role);
        this.state = res.state;
        const user = Data.getUser(this.state, id);
        return { ok: true, user: user };
      } catch (e) {
        return failure(e);
      }
    },

    async setUserActive(id, active) {
      if (this.user && this.user.id === id && !active) {
        return { ok: false, error: 'You cannot deactivate your own account.' };
      }
      try {
        const res = await Api.setUserActive(id, active);
        this.state = res.state;
        return { ok: true, user: Data.getUser(this.state, id) };
      } catch (e) {
        return failure(e);
      }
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

    async addVehicle(payload) {
      if (!this.user) return { ok: false, error: 'Not signed in.' };
      try {
        const res = await Api.addVehicle({
          plate: payload.plate,
          type: payload.type,
          ownerName: payload.ownerName,
          phone: payload.phone,
        });
        this.state = res.state;
        return { ok: true, vehicle: res.vehicle };
      } catch (e) {
        return failure(e);
      }
    },

    async updateVehicle(id, patch) {
      const vehicle = Data.getVehicle(this.state, id);
      if (!vehicle) return { ok: false, error: 'Vehicle not found.' };
      if (!this.can(['administrator']) && (!this.user || vehicle.userId !== this.user.id)) {
        return { ok: false, error: 'You can only edit your own vehicles.' };
      }
      try {
        const res = await Api.updateVehicle(id, patch);
        this.state = res.state;
        return { ok: true, vehicle: res.vehicle };
      } catch (e) {
        return failure(e);
      }
    },

    async setVehicleActive(id, active) {
      const vehicle = Data.getVehicle(this.state, id);
      if (!vehicle) return { ok: false, error: 'Vehicle not found.' };
      if (!this.can(['administrator']) && (!this.user || vehicle.userId !== this.user.id)) {
        return { ok: false, error: 'You can only manage your own vehicles.' };
      }
      try {
        const res = await Api.setVehicleActive(id, active);
        this.state = res.state;
        return { ok: true, vehicle: res.vehicle };
      } catch (e) {
        return failure(e);
      }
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

    async addLot(payload) {
      try {
        const res = await Api.addLot(payload);
        this.state = res.state;
        return { ok: true, lot: res.lot, zone: res.zone, slots: res.slots };
      } catch (e) {
        return failure(e);
      }
    },

    async addZone(lotId, name) {
      try {
        const res = await Api.addZone(lotId, name);
        this.state = res.state;
        return { ok: true, zone: res.zone };
      } catch (e) {
        return failure(e);
      }
    },

    async addSlots(payload) {
      try {
        const res = await Api.addSlots(payload);
        this.state = res.state;
        return { ok: true, slots: res.slots };
      } catch (e) {
        return failure(e);
      }
    },

    async deleteLot(id) {
      try {
        const res = await Api.deleteLot(id);
        this.state = res.state;
        return { ok: true };
      } catch (e) {
        return failure(e);
      }
    },

    async setSlotStatus(id, status) {
      if (!this.can(['attendant', 'administrator'])) {
        return { ok: false, error: 'Only attendants and administrators can change slot status.' };
      }
      const activeSession = this.state.sessions.some(function (s) { return s.slotId === id && !s.exitTime; });
      if (activeSession && status !== 'occupied') {
        return { ok: false, error: 'Check the vehicle out before changing this slot manually.' };
      }
      try {
        const res = await Api.setSlotStatus(id, status);
        this.state = res.state;
        return { ok: true, slot: Data.getSlot(this.state, id) };
      } catch (e) {
        return failure(e);
      }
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

    async book(payload) {
      if (!this.user) return { ok: false, error: 'Sign in to book a space.' };
      try {
        const res = await Api.book({
          vehicleId: payload.vehicleId,
          slotId: payload.slotId,
          startTime: payload.startTime,
          endTime: payload.endTime,
        });
        this.state = res.state;
        return { ok: true, booking: res.booking };
      } catch (e) {
        return failure(e);
      }
    },

    async modifyBooking(id, payload) {
      const booking = Data.getBooking(this.state, id);
      if (!booking) return { ok: false, error: 'Booking not found.' };
      if (!this.can(['administrator']) && (!this.user || booking.userId !== this.user.id)) {
        return { ok: false, error: 'You can only modify your own bookings.' };
      }
      try {
        const res = await Api.modifyBooking(id, payload);
        this.state = res.state;
        return { ok: true, booking: res.booking };
      } catch (e) {
        return failure(e);
      }
    },

    async cancelBooking(id) {
      const booking = Data.getBooking(this.state, id);
      if (!booking) return { ok: false, error: 'Booking not found.' };
      if (!this.can(['administrator']) && (!this.user || booking.userId !== this.user.id)) {
        return { ok: false, error: 'You can only cancel your own bookings.' };
      }
      try {
        const res = await Api.cancelBooking(id);
        this.state = res.state;
        return { ok: true, booking: Data.getBooking(this.state, id) };
      } catch (e) {
        return failure(e);
      }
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

    async checkIn(payload) {
      try {
        const res = await Api.checkIn({ plate: payload.plate, slotId: payload.slotId, vehicleId: payload.vehicleId });
        this.state = res.state;
        return { ok: true, session: res.session };
      } catch (e) {
        return failure(e);
      }
    },

    async checkOut(id) {
      try {
        const res = await Api.checkOut(id);
        this.state = res.state;
        return { ok: true, session: res.session };
      } catch (e) {
        return failure(e);
      }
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

    async paySession(id, method, token) {
      try {
        const res = await Api.paySession(id, method, token);
        this.state = res.state;
        return { ok: true, payment: res.payment, fee: res.fee };
      } catch (e) {
        return failure(e);
      }
    },

    // ------------------------------------------------------------ tariffs / reports
    tariffs() {
      return Data.listTariffs(this.state);
    },

    async setTariff(id, rate, grace) {
      try {
        const res = await Api.setTariff(id, rate, grace);
        this.state = res.state;
        return { ok: true, tariff: res.tariff };
      } catch (e) {
        return failure(e);
      }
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
