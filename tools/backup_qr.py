"""병원 안전 QR DB 백업 (장소·순찰·TBM)

기존 신고 백업(db-backup/backup.py)의 로그인·저장 기능을 빌려 쓰되 따로 실행합니다.
이 백업이 실패해도 신고 백업에는 영향이 없습니다.

- DB 는 읽기만 합니다.
- 기록은 실행할 때마다 새 폴더에 저장하고, TBM 사진은 새 것만 추가합니다.
- 저장 위치: db-backup/data_qr (공개 저장소에 올라가지 않는 곳)
- TBM 에는 작업자 이름·서명·사진이 있어 구글드라이브에는 기본으로 복사하지 않습니다.
  복사하려면 --drive "G:\\내 드라이브\\안전QR_DB백업" 을 붙이세요.

사용법: python -X utf8 tools/backup_qr.py
"""
import argparse
import base64
import datetime as dt
import importlib.util
import json
import os
import sys
import time
import traceback
import urllib.error
import uuid

HERE = os.path.dirname(os.path.abspath(__file__))
TABLES = {"sp_places": 200, "sp_patrols": 500, "sp_tbms": 50}   # 한 번에 받을 건수
PREFIX = "data:image/jpeg;base64,"


def load_base(path):
    spec = importlib.util.spec_from_file_location("report_backup", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def call(b, base, key, token, fn, args):
    """백업용 DB 함수를 부릅니다. 통신이 끊기면 두 번 더 해 봅니다."""
    for attempt in range(3):
        try:
            return b.post(f"{base}/rest/v1/rpc/{fn}", key, args, token)
        except urllib.error.HTTPError as e:
            if e.code < 500 and e.code != 429:
                raise RuntimeError(f"{fn}: {e.code} {e.read().decode('utf-8', 'replace')[:300]}") from None
            last = e
        except OSError as e:
            last = e
        time.sleep(1 + attempt * 2)
    raise last


def fetch(b, base, key, token, table, size):
    rows = []
    while True:
        part = call(b, base, key, token, "sp_backup", {"p_table": table, "p_offset": len(rows), "p_limit": size})
        rows += part["rows"]
        if not part["rows"] or len(rows) >= part["total"]:
            break
    if len(rows) != part["total"] or len({r["id"] for r in rows}) != len(rows):
        raise RuntimeError(f"{table}: 받은 {len(rows)}건과 서버 {part['total']}건이 다릅니다")
    return rows


def run(a, b, log):
    warn = []
    base, key = b.read_config(a.config)
    now = dt.datetime.now()
    snap = now.strftime("%Y-%m-%d_%H%M%S")
    photos = os.path.join(a.local, "photos")
    os.makedirs(os.path.join(a.local, "db"), exist_ok=True)
    os.makedirs(photos, exist_ok=True)

    if not os.path.exists(a.secret):
        raise RuntimeError("백업 계정이 등록되지 않았습니다. db-backup 폴더의 백업계정_설정.bat 을 먼저 실행하세요.")
    with open(a.secret, "rb") as f:
        token = b.login(base, key, b._dpapi("CryptUnprotectData", f.read()).decode("utf-8"))
    new, missing = 0, []
    try:
        data = {t: fetch(b, base, key, token, t, n) for t, n in TABLES.items()}
        for r in data["sp_tbms"]:
            name = str(uuid.UUID(r["id"])) + ".jpg"     # id 형식이 아니면 여기서 멈춥니다
            dst = os.path.join(photos, name)
            if not r["has_photo"] or os.path.exists(dst):
                continue
            try:
                raw = call(b, base, key, token, "sp_backup_photo", {"p_id": r["id"]})
                if not isinstance(raw, str) or not raw.startswith(PREFIX):
                    raise RuntimeError("사진 형식이 아닙니다")
                body = base64.b64decode(raw[len(PREFIX):], validate=True)
                if not b.is_image(body):
                    raise RuntimeError("이미지 파일이 아닙니다")
                b.write_atomic(dst, body)
                new += 1
            except Exception as e:
                missing.append(name)
                log(f"사진 실패 {name}: {type(e).__name__} {e}")
    finally:
        b.logout(base, key, token)
    if missing:
        warn.append(f"TBM 사진 {len(missing)}장을 내려받지 못했습니다.")

    # 앱에서 삭제한 TBM 도 DB 에는 deleted_at 을 채워 남기므로, 한 건이라도 줄면 알립니다.
    counts, best = {t: len(r) for t, r in data.items()}, {}
    for s in b.list_snaps(a.local):
        sm = b.load_summary(a.local, s) or {}
        if sm.get("accepted"):
            best = {}
        for t, n in (sm.get("tables") or {}).items():
            best[t] = max(best.get(t, 0), n)
    for t, n in counts.items():
        if n < best.get(t, 0) and not a.accept:
            warn.append(f"{t} 건수가 {best[t]}건에서 {n}건으로 줄었습니다. 누가 지웠는지 확인하세요.")

    tmp = os.path.join(a.local, "db", "_작성중_" + snap)
    os.makedirs(tmp)
    summary = {"backup_at": now.astimezone().isoformat(timespec="seconds"), "project": base, "tables": counts,
               "photos": {"new": new, "missing": missing}, "excluded": ["sp_settings"], "accepted": a.accept,
               "warnings": list(warn), "sha256": {}}
    for t, rows in data.items():
        p = os.path.join(tmp, t + ".json")
        b.write_atomic(p, json.dumps(rows, ensure_ascii=False, indent=1).encode("utf-8"))
        with open(p, encoding="utf-8") as f:
            if json.load(f) != rows:
                raise RuntimeError(t + ": 저장한 파일을 다시 읽은 결과가 다릅니다")
        summary["sha256"][t + ".json"] = b.sha(p)
    b.write_atomic(os.path.join(tmp, "summary.json"), json.dumps(summary, ensure_ascii=False, indent=1).encode("utf-8"))
    os.rename(tmp, os.path.join(a.local, "db", snap))
    log(f"이 PC 저장 {snap} {counts} 새 사진 {new}장, 실패 {len(missing)}장")

    roots = [a.local]
    if a.drive:
        try:
            ns, np = b.mirror(a.local, a.drive)
            log(f"구글드라이브 복사: 백업 {ns}개, 사진 {np}장")
            roots.append(a.drive)
        except Exception as e:
            log("구글드라이브 실패: " + traceback.format_exc())
            warn.append(f"구글드라이브 복사 실패 (이 PC 에는 저장됨): {e}")
    if not warn:
        for root in roots:
            b.prune(root, now.date(), log)
    return warn


def main():
    code = os.path.join(HERE, "..", "..")
    p = argparse.ArgumentParser()
    p.add_argument("--base", default=os.path.join(code, "db-backup", "backup.py"), help="기존 신고 백업 프로그램")
    p.add_argument("--config", default=os.path.join(HERE, "..", "config.js"))
    p.add_argument("--local", default=os.path.join(code, "db-backup", "data_qr"))
    p.add_argument("--secret", default=os.path.join(code, "db-backup", "백업계정.bin"))
    p.add_argument("--drive", default="", help="구글드라이브 폴더 (비우면 복사하지 않음)")
    p.add_argument("--no-alert", action="store_true")
    p.add_argument("--accept", action="store_true", help="건수 감소를 정상으로 인정하고 기준을 다시 잡음")
    a = p.parse_args()
    a.local = os.path.abspath(a.local)
    os.makedirs(a.local, exist_ok=True)

    def log(msg):
        line = f"{dt.datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
        with open(os.path.join(a.local, "backup.log"), "a", encoding="utf-8") as f:
            f.write(line + "\n")
        if sys.stdout:
            print(line)

    b = None
    try:
        b = load_base(a.base)
        warn = run(a, b, log)
    except Exception as e:
        log("백업 실패: " + traceback.format_exc())
        warn = [f"백업이 실패했습니다: {e}"]
    for w in warn:
        log("경고: " + w)
    if warn and b and not a.no_alert:
        b.alert("[병원 안전 QR]\n\n" + "\n\n".join(warn) + "\n\n기록: " + os.path.join(a.local, "backup.log"))
    if not warn:
        log("정상 완료")
    return 1 if warn else 0


if __name__ == "__main__":
    sys.exit(main())
