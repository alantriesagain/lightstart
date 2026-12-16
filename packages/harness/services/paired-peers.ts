// The paired peers a store keeps in peers/peers.json, as the devices service reads them: each
// peer's id, name, address and mDNS host name. A peer's other fields (its keys and tokens) are
// kept as the file wrote them when an address is refreshed.
import { chmodSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeAtomic } from "@lightstart/lib/fs.ts";
import { listOf, parseJson, recordOf, str } from "@lightstart/lib/json.ts";

export class PairedPeer {
  readonly id: string;
  readonly name: string;
  readonly address: string;
  readonly host: string;

  constructor(id: string, name: string, address: string, host: string) {
    this.id = id;
    this.name = name;
    this.address = address;
    this.host = host;
  }
}

export class PairedPeers {
  readonly file: string;

  constructor(root: string) {
    this.file = join(root, "peers", "peers.json");
  }

  private root(): Record<string, unknown> | null {
    try {
      return recordOf(parseJson(readFileSync(this.file, "utf8")));
    } catch {
      return null;
    }
  }

  list(): PairedPeer[] {
    const r = this.root();
    const out: PairedPeer[] = [];
    if (r === null) return out;
    for (const v of listOf(r["peers"])) {
      const p = recordOf(v);
      if (p === null) continue;
      const id = str(p["id"]);
      if (id.length === 0) continue;
      out.push(new PairedPeer(id, str(p["name"]), str(p["address"]), str(p["host"])));
    }
    return out;
  }

  find(id: string): PairedPeer | null {
    for (const p of this.list()) if (p.id === id) return p;
    return null;
  }

  update(id: string, address: string, host: string): void {
    const r = this.root();
    if (r === null) return;
    let changed = false;
    for (const v of listOf(r["peers"])) {
      const p = recordOf(v);
      if (p === null || str(p["id"]) !== id) continue;
      p["address"] = address;
      p["host"] = host;
      changed = true;
    }
    if (!changed) return;
    writeAtomic(this.file, JSON.stringify(r, null, 2) + "\n");
    chmodSync(this.file, 0o600);
  }
}
