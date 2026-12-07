/* Smart Parking Management System — API client
 * Talks to the Node/Express backend. Replaces localStorage persistence.
 * Loaded as a classic script before app.js.
 */
(function (global) {
  'use strict';

  const TOKEN_KEY = 'spms_token_v1';

  const Api = {
    base: '/api',

    token() {
      try { return localStorage.getItem(TOKEN_KEY); } catch (e) { return this._token || null; }
    },

    setToken(value) {
      this._token = value || null;
      try {
        if (value) localStorage.setItem(TOKEN_KEY, value);
        else localStorage.removeItem(TOKEN_KEY);
      } catch (e) { /* storage unavailable — keep in memory */ }
    },

    async request(method, path, body) {
      const headers = {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const token = this.token();
      if (token) headers.Authorization = 'Bearer ' + token;

      let res;
      try {
        res = await fetch(this.base + path, {
          method: method,
          headers: headers,
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch (e) {
        const err = new Error('Cannot reach the server. Is the backend running?');
        err.offline = true;
        throw err;
      }

      let data = null;
      const text = await res.text();
      if (text) { try { data = JSON.parse(text); } catch (e) { data = { error: text }; } }

      if (!res.ok) {
        const err = new Error((data && data.error) || ('Request failed (' + res.status + ')'));
        err.status = res.status;
        err.data = data;
        if (res.status === 401) this.setToken(null);
        throw err;
      }
      return data || {};
    },

    // ---------------------------------------------------------------- reads
    getState() { return this.request('GET', '/state'); },
    me() { return this.request('GET', '/auth/me'); },
    report() { return this.request('GET', '/reports'); },

    // ---------------------------------------------------------------- auth
    login(email, password) { return this.request('POST', '/auth/login', { email: email, password: password }); },
    register(payload) { return this.request('POST', '/auth/register', payload); },
    logout() { return this.request('POST', '/auth/logout'); },
    profile(patch) { return this.request('PATCH', '/auth/profile', patch); },

    // ---------------------------------------------------------------- users
    addUser(payload) { return this.request('POST', '/users', payload); },
    setUserRole(id, role) { return this.request('PATCH', '/users/' + encodeURIComponent(id) + '/role', { role: role }); },
    setUserActive(id, active) { return this.request('PATCH', '/users/' + encodeURIComponent(id) + '/active', { active: !!active }); },

    // ---------------------------------------------------------------- vehicles
    addVehicle(payload) { return this.request('POST', '/vehicles', payload); },
    updateVehicle(id, patch) { return this.request('PATCH', '/vehicles/' + encodeURIComponent(id), patch); },
    setVehicleActive(id, active) { return this.request('PATCH', '/vehicles/' + encodeURIComponent(id) + '/active', { active: !!active }); },

    // ---------------------------------------------------------------- facility
    addLot(payload) { return this.request('POST', '/facility/lots', payload); },
    deleteLot(id) { return this.request('DELETE', '/facility/lots/' + encodeURIComponent(id)); },
    addZone(lotId, name) { return this.request('POST', '/facility/zones', { lotId: lotId, name: name }); },
    addSlots(payload) { return this.request('POST', '/facility/slots', payload); },
    setSlotStatus(id, status) { return this.request('PATCH', '/slots/' + encodeURIComponent(id) + '/status', { status: status }); },

    // ---------------------------------------------------------------- bookings
    book(payload) { return this.request('POST', '/bookings', payload); },
    modifyBooking(id, payload) { return this.request('PATCH', '/bookings/' + encodeURIComponent(id), payload); },
    cancelBooking(id) { return this.request('DELETE', '/bookings/' + encodeURIComponent(id)); },

    // ---------------------------------------------------------------- sessions
    checkIn(payload) { return this.request('POST', '/sessions/checkin', payload); },
    checkOut(id) { return this.request('POST', '/sessions/' + encodeURIComponent(id) + '/checkout'); },
    paySession(id, method, token) {
      return this.request('POST', '/sessions/' + encodeURIComponent(id) + '/pay', { method: method, token: token });
    },

    // ---------------------------------------------------------------- tariffs / admin
    setTariff(id, ratePerHour, graceMinutes) {
      return this.request('PATCH', '/tariffs/' + encodeURIComponent(id), { ratePerHour: ratePerHour, graceMinutes: graceMinutes });
    },
    reset() { return this.request('POST', '/reset'); },
  };

  global.Api = Api;
})(window);
