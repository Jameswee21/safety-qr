// data/places.js 를 읽어 sql/2-seed.sql 을 만듭니다.  사용법: node scripts/make-seed.mjs
import { readFileSync, writeFileSync } from "node:fs";
const root = new URL("../", import.meta.url);
const window = {};
new Function("window", readFileSync(new URL("data/places.js", root), "utf8"))(window);
const lit = (s) => "'" + s.replaceAll("'", "''") + "'";
const rows = window.SEED_PLACES.map(({ code, ...data }) => `  (${lit(code)}, ${lit(JSON.stringify(data))}::jsonb, 'seed')`);
writeFileSync(new URL("sql/2-seed.sql", root),
`-- 병원 안전 QR ② 장소 기본자료 (scripts/make-seed.mjs 가 만든 파일)
-- 1-setup.sql 다음에 한 번 실행합니다. 이미 있는 장소는 덮어쓰지 않습니다.
insert into public.sp_places (code, data, updated_by) values
${rows.join(",\n")}
on conflict (code) do nothing;
`);
console.log(rows.length + "개 장소를 sql/2-seed.sql 에 썼습니다.");
