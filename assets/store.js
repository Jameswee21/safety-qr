// ===============================================
// 저장 계층
//  - config.js 에 Supabase 값이 있으면 운영 모드 (DB 함수 sp_* 만 호출)
//  - 없으면 시험 모드 (이 브라우저의 localStorage)
//  두 모드의 함수 이름과 결과 모양은 같습니다.
// ===============================================
(function () {
  const CFG = window.APP_CONFIG;
  const fail = (m, code) => Object.assign(new Error(m), { code });
  const EDITORS = ["master", "safety_staff"];

  // ---------- 시험 모드 ----------
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => {
    try { localStorage.setItem(k, JSON.stringify(v)); }
    catch { throw fail("이 브라우저의 저장 공간이 가득 찼습니다. (시험 모드의 한계)"); }
  };
  const between = (from, to) => (x) => { const d = ymd(x.at); return d >= from && d <= to; };
  const newest = (a, b) => (a.at < b.at ? 1 : -1);

  const Demo = {
    mode: "demo",
    demoHint: "시험용 비밀번호: demo1234",
    demoPatrolCode: "123456",
    _places() {
      const saved = read("sp_places", {});
      const base = Object.fromEntries(SEED_PLACES.map((p) => [p.code, p]));
      return Object.values({ ...base, ...saved }).sort((a, b) => (a.sort ?? 999) - (b.sort ?? 999));
    },
    async role() { return sessionStorage.getItem("sp_demo_role") || ""; },
    async signIn(acc, pw) {
      if (pw !== "demo1234") throw fail("비밀번호가 올바르지 않습니다.");
      sessionStorage.setItem("sp_demo_role", acc);
      return acc;
    },
    async signOut() { sessionStorage.removeItem("sp_demo_role"); },
    async places() {
      const all = await this.role();
      return this._places().filter((p) => all || p.active !== false);
    },
    async placeSave(code, data) { write("sp_places", { ...read("sp_places", {}), [code]: { ...data, code } }); },
    async patrolAdd(place, name, code) {
      if (code !== read("sp_code", this.demoPatrolCode)) throw fail("순찰 코드가 맞지 않습니다", "28P01");
      const p = this._places().find((x) => x.code === place && x.patrol && x.active !== false);
      if (!p) throw fail("순찰 대상 장소가 아닙니다");
      const list = read("sp_patrols", []);
      const dup = list.find((x) => !x.deletedAt && x.place === place && x.name === name && Date.now() - Date.parse(x.at) < 600000);
      if (dup) return { ...dup, dup: true };
      const row = { id: crypto.randomUUID(), at: new Date().toISOString(), place, placeName: p.name, name, result: "scan", checks: [], memo: "", finishedAt: null };
      write("sp_patrols", [row, ...list]);
      return row;
    },
    async patrolFinish(id, result, checks, memo) {
      const list = read("sp_patrols", []);
      const row = list.find((x) => x.id === id && !x.finishedAt && x.result === "scan" && !x.deletedAt);
      if (!row) throw fail("이미 저장한 순찰입니다. QR을 다시 스캔해 주세요");
      Object.assign(row, { result, checks, memo, finishedAt: new Date().toISOString() });
      write("sp_patrols", list);
      return row;
    },
    async patrols(from, to) { return read("sp_patrols", []).filter((x) => !x.deletedAt).filter(between(from, to)).sort(newest).map(this._withLog); },
    async patrolCodeSet(code) {
      if (code.length < 6) throw fail("순찰 코드는 6자 이상이어야 합니다");
      write("sp_code", code);
    },
    async tbmAdd(data, photo) {
      const p = this._places().find((x) => x.code === data.place);
      const row = { ...data, id: crypto.randomUUID(), at: new Date().toISOString(), placeName: p.name, headcount: data.attendees.length, photo };
      write("sp_tbms", [row, ...read("sp_tbms", [])]);
      return { id: row.id, at: row.at, placeName: row.placeName };
    },
    async tbms(from, to) { return read("sp_tbms", []).filter((x) => !x.deletedAt).filter(between(from, to)).sort(newest); },
    async tbm(id) { const t = read("sp_tbms", []).find((x) => x.id === id && !x.deletedAt); return t ? this._withLog(t) : null; },
    // 마스터의 수정·삭제. change 가 기록을 바꾸고 { action, before } 를 돌려주면 이력에 남깁니다.
    _withLog(t) {
      const log = t.history || [];
      return { ...t, rev: log.length, edits: log.map((e) => ({ at: e.at, reason: e.reason, fields: Object.keys(e.before || {}) })) };
    },
    async _change(key, id, reason, change) {
      if (await this.role() !== "master") throw fail("기록은 마스터만 고칠 수 있습니다", "42501");
      if (!reason.trim()) throw fail("사유를 입력해 주세요");
      const list = read(key, []), t = list.find((x) => x.id === id && !x.deletedAt);
      if (!t) throw fail("기록을 찾을 수 없습니다");
      const entry = change(t);
      t.history = [...(t.history || []), { at: new Date().toISOString(), reason: reason.trim(), ...entry }];
      write(key, list);
    },
    _sameRev(t, rev) { if (rev !== (t.history || []).length) throw fail("그사이 다른 곳에서 고친 기록입니다. 다시 열어 주세요"); },
    _before(t, next) {
      const keys = Object.keys(next).filter((k) => JSON.stringify(t[k] ?? "") !== JSON.stringify(next[k]));
      if (!keys.length) throw fail("바뀐 내용이 없습니다");
      return Object.fromEntries(keys.map((k) => [k, t[k] ?? null]));
    },
    _drop: (t) => { t.deletedAt = new Date().toISOString(); return { action: "delete" }; },
    async patrolUpdate(id, rev, p, reason) {
      await this._change("sp_patrols", id, reason, (t) => {
        this._sameRev(t, rev);
        const next = { ...p, checks: t.checks.map((c, i) => ({ ...c, ok: p.checks[i] })) };
        if (next.result !== "bad" && next.checks.some((c) => c.ok === false)) throw fail("이상으로 표시한 항목이 있으면 결과도 이상이어야 합니다");
        const before = this._before(t, next);
        Object.assign(t, next);
        return { action: "edit", before };
      });
    },
    async patrolDelete(id, reason) { await this._change("sp_patrols", id, reason, this._drop); },
    async tbmUpdate(id, rev, p, reason) {
      await this._change("sp_tbms", id, reason, (t) => {
        this._sameRev(t, rev);
        const next = { ...p, attendees: p.attendees.map((a) => ({ ...t.attendees[a.i], name: a.name })) };
        for (const k of ["ppe", "checks"]) next[k] = (t[k] || []).map((c, i) => ({ ...c, ok: p[k][i] }));
        const before = this._before(t, next);
        if (before.place) { before.placeName = t.placeName; next.placeName = this._places().find((x) => x.code === p.place).name; }
        Object.assign(t, next, { headcount: next.attendees.length });
        return { action: "edit", before };
      });
    },
    async tbmDelete(id, reason) { await this._change("sp_tbms", id, reason, this._drop); }
  };

  // ---------- 운영 모드 ----------
  const KEY = "sp_auth";
  const Live = {
    mode: "live",
    // 로그인 정보는 탭을 닫으면 사라집니다.
    _session() { try { return JSON.parse(sessionStorage.getItem(KEY)); } catch { return null; } },
    _keep(s) {
      sessionStorage.setItem(KEY, JSON.stringify({
        token: s.access_token, refresh: s.refresh_token,
        exp: Date.now() + (s.expires_in - 60) * 1000, role: (s.user.app_metadata || {}).role || ""
      }));
    },
    async _http(path, body, token) {
      let res;
      try {
        res = await fetch(CFG.supabaseUrl.replace(/\/$/, "") + path, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: CFG.supabaseAnonKey, Authorization: "Bearer " + (token || CFG.supabaseAnonKey) },
          body: JSON.stringify(body)
        });
      } catch { throw fail("인터넷에 연결되지 않아 처리하지 못했습니다. 신호가 잡히는 곳에서 다시 시도해 주세요.", "network"); }
      const text = await res.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { /* 본문이 JSON 이 아님 */ }
      if (!res.ok) throw Object.assign(fail((json && (json.message || json.msg)) || `서버 오류가 났습니다. (${res.status})`, json && (json.code || json.error_code)), { status: res.status });
      return json;
    },
    _refreshing: null,
    async _token() {
      const s = this._session();
      if (!s) return null;
      if (Date.now() < s.exp) return s.token;
      // 동시에 여러 요청이 와도 갱신은 한 번만 합니다.
      this._refreshing ||= this._http("/auth/v1/token?grant_type=refresh_token", { refresh_token: s.refresh })
        .then((n) => { this._keep(n); return n.access_token; })
        .catch((e) => {
          if (e.code === "network") throw e;
          sessionStorage.removeItem(KEY);
          throw fail("로그인이 만료되었습니다. 다시 로그인해 주세요.", "expired");
        })
        .finally(() => { this._refreshing = null; });
      return this._refreshing;
    },
    async _rpc(fn, args) { return this._http("/rest/v1/rpc/" + fn, args || {}, await this._token()); },

    async role() { const s = this._session(); return s ? s.role : ""; },
    async signIn(acc, pw) {
      let s;
      try { s = await this._http("/auth/v1/token?grant_type=password", { email: CFG.accounts[acc].email, password: pw }); }
      catch (e) {
        if (e.code === "network") throw e;
        throw fail(e.status === 429 ? "로그인 시도가 너무 많습니다. 잠시 후 다시 해 주세요." : "비밀번호가 올바르지 않습니다.");
      }
      const role = (s.user.app_metadata || {}).role;
      if (!CFG.accounts[role]) throw fail("이 화면을 볼 권한이 없는 계정입니다.");
      this._keep(s);
      return role;
    },
    async signOut() { sessionStorage.removeItem(KEY); },
    places() { return this._rpc("sp_place_list"); },
    placeSave(code, data) { return this._rpc("sp_place_save", { p_code: code, p_data: data }); },
    patrolAdd(place, name, code) { return this._rpc("sp_patrol_add", { p_place: place, p_name: name, p_code: code }); },
    patrolFinish(id, result, checks, memo) { return this._rpc("sp_patrol_finish", { p_id: id, p_result: result, p_checks: checks, p_memo: memo }); },
    patrols(from, to) { return this._rpc("sp_patrol_list", { p_from: from, p_to: to }); },
    patrolUpdate(id, rev, p, reason) { return this._rpc("sp_patrol_update", { p_id: id, p_rev: rev, p, p_reason: reason }); },
    patrolDelete(id, reason) { return this._rpc("sp_patrol_delete", { p_id: id, p_reason: reason }); },
    patrolCodeSet(code) { return this._rpc("sp_patrol_code_set", { p_new: code }); },
    tbmAdd(data, photo) { return this._rpc("sp_tbm_add", { p: data, p_photo: photo }); },
    tbms(from, to) { return this._rpc("sp_tbm_list", { p_from: from, p_to: to }); },
    tbm(id) { return this._rpc("sp_tbm_get", { p_id: id }); },
    tbmUpdate(id, rev, p, reason) { return this._rpc("sp_tbm_update", { p_id: id, p_rev: rev, p, p_reason: reason }); },
    tbmDelete(id, reason) { return this._rpc("sp_tbm_delete", { p_id: id, p_reason: reason }); }
  };

  // 운영 DB에는 한 번 저장한 기록이 계속 남으므로, 이 PC(localhost)에서 열면 DB가 설정돼 있어도 시험 모드로 시작합니다.
  // 주소 끝에 ?demo=1 (시험) 또는 ?demo=0 (운영)을 붙이면 그 탭에서 바꿔 쓸 수 있습니다.
  const asked = new URLSearchParams(location.search).get("demo");
  if (asked === "1" || asked === "0") sessionStorage.setItem("sp_demo", asked);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const demo = (sessionStorage.getItem("sp_demo") ?? (local ? "1" : "0")) === "1";
  window.Store = !demo && CFG.supabaseUrl && CFG.supabaseAnonKey ? Live : Demo;
  Store.canEdit = (role) => EDITORS.includes(role);
  Store.canFix = (role) => role === "master";   // 화면 표시용. 실제 권한은 DB 함수가 확인합니다
})();
