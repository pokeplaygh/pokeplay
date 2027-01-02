// Lists the Core plugins on cards (type, authority).  npx tsx plugdump.mts <card> [<card>...]
import { base58 } from "@pn/shared";
import { rpc } from "./src/collectorcrypt.ts";
const mints = process.argv.slice(2);
const r = await rpc("getMultipleAccounts", [mints, { encoding: "base64", commitment: "confirmed" }]);
const KNOWN: Record<string, string> = { GachaNgyXTU3zFogQ8Z5jR2BLXs8215X2AtEH18VxJq3: "CC-gacha-authority" };
r.value.forEach((acc: any, n: number) => { try { one(acc, n); } catch (e) { console.log(n, "unreadable:", acc?.owner?.slice(0, 6), "len", acc?.data?.[0]?.length, (e as Error).message); } });
function one(acc: any, n: number) {
  if (!acc) return console.log(n, "no account");
  const d = new Uint8Array(Buffer.from(acc.data[0], "base64")), dv = new DataView(d.buffer, d.byteOffset);
  let at = 33; const ua = d[at]; at += 1 + (ua === 0 ? 0 : 32);
  at += 4 + dv.getUint32(at, true); at += 4 + dv.getUint32(at, true);
  at += d[at] === 1 ? 9 : 1; // seq
  if (at >= d.length) return console.log(n, "len", d.length, "no plugins");
  const regOff = Number(dv.getBigUint64(at + 1, true));
  let p = regOff + 1; const count = dv.getUint32(p, true); p += 4;
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const type = d[p++]; const a = d[p++]; let auth = ["None", "Owner", "UpdateAuthority"][a] ?? "";
    if (a === 3) { const k = base58(d.subarray(p, p + 32)); auth = "Address:" + (KNOWN[k] ?? k.slice(0, 6) + "…"); p += 32; }
    const off = Number(dv.getBigUint64(p, true)); p += 8;
    out.push(`type ${type} auth ${auth} data[${[...d.subarray(off, off + 3)].join(",")}]`);
  }
  console.log(n, "len", d.length, "updateAuthKind", ua, "| plugins:", out.join(" ; "));
}
