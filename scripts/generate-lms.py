#!/usr/bin/env python3
"""Generate WHO Child Growth Standards LMS reference data (Permenkes No. 2/2020).

Source files are the official WHO expanded tables, downloaded from cdn.who.int
and mirrored in the open-source package SunnySeedApp/who-growth-standards
(MIT licensed code; reference data remains WHO's work).

Run:  python scripts/generate-lms.py <folder-with-wfa.ts-lhfa.ts-wfl.ts-wfh.ts>
Outputs:
  src/modules/zscore/data/lms-permenkes-2-2020-v1.json
  supabase/migrations/20261229000001_init.sql   (bagian INSERT tabel_z_score)
"""
import json, math, re, sys, os

VERSION = "permenkes-2-2020-v1"
SOURCE = "WHO Child Growth Standards (diadopsi Permenkes No. 2/2020)"

def parse(path):
    s = open(path, encoding="utf-8").read()
    out = {}
    for m in re.finditer(r"export const (\w+): LmsTable = \{(.*?)\n\};", s, re.S):
        name, body = m.group(1), m.group(2)
        sex = re.search(r'sex: "([^"]+)"', body).group(1)
        start = float(re.search(r"start: ([\d.]+)", body).group(1))
        step = float(re.search(r"step: ([\d.]+)", body).group(1))
        xaxis = re.search(r'xAxis: "([^"]+)"', body).group(1)
        lms = re.search(r"lms: \[(.*?)\n  \]", body, re.S).group(1)
        rows = [[float(a), float(b), float(c)] for a, b, c in
                re.findall(r"\[(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)\]", lms)]
        ind = name.split("_")[0].lower()  # wfa / lhfa / wfl / wfh
        out[(ind, sex)] = {"xAxis": xaxis, "start": start, "step": step, "rows": rows}
    return out

def main(src):
    tabs = {}
    for f in ["wfa", "lhfa", "wfl", "wfh"]:
        tabs.update(parse(os.path.join(src, f + ".ts")))
    mapping = {
        ("wfa", "male"): "bbu", ("wfa", "female"): "bbu",
        ("lhfa", "male"): "tbu", ("lhfa", "female"): "tbu",
        ("wfl", "male"): "bbtb", ("wfl", "female"): "bbtb",
        ("wfh", "male"): "bbtb", ("wfh", "female"): "bbtb",
    }
    out = {"versi": VERSION, "sumber": SOURCE, "tabel": []}
    for (ind, sex), tab in tabs.items():
        out["tabel"].append({
            "indikator": mapping[(ind, sex)],
            "jenisKelamin": "L" if sex == "male" else "P",
            "xAxis": tab["xAxis"],
            "start": tab["start"],
            "step": tab["step"],
            "rows": tab["rows"],
        })
    # urutkan deterministik
    out["tabel"].sort(key=lambda t: (t["indikator"], t["jenisKelamin"], t["xAxis"]))
    dest = os.path.join(os.path.dirname(__file__), "..", "src", "modules", "zscore", "data",
                        f"lms-{VERSION}.json")
    with open(dest, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    print("wrote", dest, os.path.getsize(dest), "bytes")

    # Emit SQL insert file (dipakai migration 001)
    lines = []
    for t in out["tabel"]:
        data = json.dumps({"xAxis": t["xAxis"], "start": t["start"], "step": t["step"], "rows": t["rows"]},
                          separators=(",", ":"))
        lines.append(
            "INSERT INTO tabel_z_score (id_versi, indikator, jenis_kelamin, sumber, x_axis, start_nilai, step_nilai, jumlah_baris, data)\n"
            f"VALUES ('{VERSION}', '{t['indikator']}', '{t['jenisKelamin']}', '{SOURCE}', '{t['xAxis']}', "
            f"{t['start']}, {t['step']}, {len(t['rows'])}, $lms${data}$lms$)\n"
            "ON CONFLICT (id_versi, indikator, jenis_kelamin, x_axis) DO NOTHING;\n"
        )
    sql_dest = os.path.join(os.path.dirname(__file__), "..", "supabase", "migrations", "lms-seed.sql")
    with open(sql_dest, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    print("wrote", sql_dest, os.path.getsize(sql_dest), "bytes")

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".lms")
