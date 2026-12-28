from __future__ import annotations
import argparse, csv, hashlib, hmac, json, os, re, sqlite3, time, uuid
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Iterable

FILES = {"patients": "patients.csv", "conditions": "conditions.csv", "medications": "medications.csv", "observations": "observations.csv"}
SCHEMAS = {
 "patients": ["Id","BIRTHDATE","DEATHDATE","SSN","DRIVERS","PASSPORT","PREFIX","FIRST","LAST","SUFFIX","MAIDEN","MARITAL","RACE","ETHNICITY","GENDER","BIRTHPLACE","ADDRESS","CITY","STATE","COUNTY","ZIP","LAT","LON","HEALTHCARE_EXPENSES","HEALTHCARE_COVERAGE"],
 "conditions": ["START","STOP","PATIENT","ENCOUNTER","CODE","DESCRIPTION"],
 "medications": ["START","STOP","PATIENT","PAYER","ENCOUNTER","CODE","DESCRIPTION","BASE_COST","PAYER_COVERAGE","DISPENSES","TOTALCOST","REASONCODE","REASONDESCRIPTION"],
 "observations": ["DATE","PATIENT","ENCOUNTER","CODE","DESCRIPTION","VALUE","UNITS","TYPE"]
}
REQUIRED_COLS = {
 "patients": {"Id","BIRTHDATE"},
 "conditions": {"START","PATIENT","CODE","DESCRIPTION"},
 "medications": {"START","PATIENT","CODE","DESCRIPTION"},
 "observations": {"DATE","PATIENT","CODE","VALUE","UNITS","DESCRIPTION"},
}
ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?$")

def day(value: str):
    value=(value or "").strip()
    if not value or not ISO_DATE_RE.match(value): return None
    try: return date.fromisoformat(value[:10]).isoformat()
    except ValueError: return None

def pseudonym(secret: bytes, namespace: str, original: str) -> str:
    digest=hmac.new(secret, f"{namespace}:{original}".encode(), hashlib.sha256).hexdigest()[:20]
    return f"{namespace.upper()}-{digest}"

def validate_header(path: Path, kind: str):
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        reader=csv.DictReader(f)
        if reader.fieldnames is None:
            raise ValueError(f"{path.name}: missing header")
        missing_cols=sorted(REQUIRED_COLS[kind]-set(reader.fieldnames))
        if missing_cols:
            raise ValueError(f"{path.name}: missing required columns: {', '.join(missing_cols)}")

def read_rows(path: Path):
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        reader=csv.DictReader(f)
        if reader.fieldnames is None: raise ValueError(f"{path.name}: missing header")
        yield from reader

def init_db(conn):
    conn.executescript('''
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS patients(patient_key TEXT PRIMARY KEY,birth_date TEXT);
    CREATE TABLE IF NOT EXISTS conditions(patient_key TEXT,start_date TEXT,code TEXT,description TEXT);
    CREATE TABLE IF NOT EXISTS medications(patient_key TEXT,start_date TEXT,generic_name TEXT,code TEXT);
    CREATE TABLE IF NOT EXISTS observations(patient_key TEXT,observation_date TEXT,code TEXT,value REAL,unit TEXT,description TEXT);
    CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,source_file TEXT,row_number INTEGER,reason TEXT);
    CREATE TABLE IF NOT EXISTS pipeline_stats(source_file TEXT PRIMARY KEY,input_rows INTEGER,accepted_rows INTEGER,rejected_rows INTEGER,duplicate_rows INTEGER,missing_values INTEGER);
    CREATE TABLE IF NOT EXISTS query_history(fingerprint TEXT PRIMARY KEY,created_at TEXT NOT NULL);
    ''')

def pipeline(data_dir: Path, db_path: Path, secret: bytes):
    missing=[f for f in FILES.values() if not (data_dir/f).is_file()]
    if missing: raise FileNotFoundError("Missing required CSV files: "+", ".join(missing))
    # Validate all required CSV headers before modifying the existing database.
    for kind, fname in FILES.items():
        validate_header(data_dir/fname, kind)
    t0 = time.perf_counter()
    started_at = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    conn=sqlite3.connect(db_path, isolation_level=None)
    try:
        init_db(conn)
        conn.execute("BEGIN IMMEDIATE")
        try:
            conn.execute("DELETE FROM patients"); conn.execute("DELETE FROM conditions"); conn.execute("DELETE FROM medications"); conn.execute("DELETE FROM observations"); conn.execute("DELETE FROM audit"); conn.execute("DELETE FROM pipeline_stats")
            known=set(); stats={}
            # Patients establish the valid source-key set; original IDs never enter the database.
            name=FILES['patients']; total=accepted=rejected=duplicates=missing_values=0
            for n,row in enumerate(read_rows(data_dir/name),2):
                total+=1; original=(row.get('Id') or '').strip(); birth=day(row.get('BIRTHDATE',''))
                if not original: rejected+=1; conn.execute("INSERT INTO audit(source_file,row_number,reason) VALUES(?,?,?)",(name,n,"missing patient identifier")); continue
                if not birth: rejected+=1; conn.execute("INSERT INTO audit(source_file,row_number,reason) VALUES(?,?,?)",(name,n,"missing or invalid birth date")); continue
                if original in known: duplicates+=1; continue
                key=pseudonym(secret,'patient',original); known.add(original)
                conn.execute("INSERT INTO patients VALUES(?,?)",(key,birth)); accepted+=1
                missing_values += sum(1 for k in ('GENDER','RACE','ETHNICITY') if not (row.get(k) or '').strip())
            stats[name]=(total,accepted,rejected,duplicates,missing_values)
            # Child tables: validate FK/date, normalize generic drug names, and reject exact duplicates.
            for kind in ('conditions','medications','observations'):
                name=FILES[kind]; total=accepted=rejected=duplicates=missing_values=0; seen=set(); batch=[]
                for n,row in enumerate(read_rows(data_dir/name),2):
                    total+=1; original=(row.get('PATIENT') or '').strip()
                    rawdate=row.get('START','') if kind!='observations' else row.get('DATE','')
                    normalized=day(rawdate)
                    reason=None
                    if not original or original not in known: reason='unknown or missing patient reference'
                    elif not normalized: reason='missing or impossible date'
                    if reason:
                        rejected+=1; conn.execute("INSERT INTO audit(source_file,row_number,reason) VALUES(?,?,?)",(name,n,reason)); continue
                    # Only exact source-row duplicates are removed. Repeated clinical events with
                    # different encounter/payer/source fields must remain distinct.
                    raw_fingerprint=hashlib.sha256('\x1f'.join((row.get(k) or '') for k in SCHEMAS[kind]).encode()).digest()
                    if raw_fingerprint in seen: duplicates+=1; continue
                    key=pseudonym(secret,'patient',original)
                    if kind=='conditions':
                        values=(key,normalized,(row.get('CODE') or '').strip(),(row.get('DESCRIPTION') or '').strip())
                    elif kind=='medications':
                        desc=(row.get('DESCRIPTION') or '').strip()
                        # Generic name is normalized to a case-folded ingredient label; raw product details are not exposed.
                        generic='metformin' if re.search(r'\bmetformin\b',desc,re.I) else re.sub(r'\s+',' ',desc).casefold()
                        values=(key,normalized,generic,(row.get('CODE') or '').strip())
                    else:
                        val=(row.get('VALUE') or '').strip()
                        try: numeric=float(val)
                        except (TypeError,ValueError): numeric=None
                        code=(row.get('CODE') or '').strip(); unit=(row.get('UNITS') or '').strip()
                        # Convert only mathematically equivalent units. Do not conflate indexed
                        # eGFR (per 1.73 m²) with absolute mL/min: reject that non-comparable unit.
                        if code=='10834-0' and unit=='g/dL' and numeric is not None: numeric*=10; unit='g/L'
                        elif code in ('1742-6','1920-8','6768-6') and unit=='[iU]/L': unit='U/L'
                        elif code=='33914-3' and unit=='mL/min':
                            rejected+=1; conn.execute("INSERT INTO audit(source_file,row_number,reason) VALUES(?,?,?)",(name,n,"non-equivalent eGFR unit mL/min; indexed unit required for this LOINC")); continue
                        values=(key,normalized,code,numeric,unit,(row.get('DESCRIPTION') or '').strip())
                        if numeric is None: missing_values+=1
                    seen.add(raw_fingerprint); batch.append(values); accepted+=1
                    if kind=='conditions' and len(batch)>=5000:
                        conn.executemany("INSERT INTO conditions VALUES(?,?,?,?)",batch); batch=[]
                    elif kind=='medications' and len(batch)>=5000:
                        conn.executemany("INSERT INTO medications VALUES(?,?,?,?)",batch); batch=[]
                    elif kind=='observations' and len(batch)>=10000:
                        conn.executemany("INSERT INTO observations VALUES(?,?,?,?,?,?)",batch); batch=[]
                if batch:
                    table=kind
                    marks=','.join('?' for _ in batch[0])
                    conn.executemany(f"INSERT INTO {table} VALUES({marks})",batch)
                stats[name]=(total,accepted,rejected,duplicates,missing_values)
            for file,values in stats.items():
                conn.execute("INSERT INTO pipeline_stats VALUES(?,?,?,?,?,?)",(file,*values))
            has_runs = conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='processing_runs'").fetchone()
            if has_runs:
                duration_ms = int((time.perf_counter() - t0) * 1000)
                completed_at = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
                per_file = [
                    {'file':k,'input_rows':v[0],'accepted_rows':v[1],'rejected_rows':v[2],'duplicate_rows':v[3],'missing_values':v[4]}
                    for k,v in sorted(stats.items())
                ]
                conn.execute(
                    """INSERT INTO processing_runs(
                        run_id, started_at, completed_at, duration_ms, status,
                        total_input_rows, total_accepted_rows, total_rejected_rows,
                        total_duplicate_rows, total_missing_values, pipeline_version,
                        per_file_json, notes
                    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (
                        f"run-{uuid.uuid4().hex[:10]}",
                        started_at,
                        completed_at,
                        duration_ms,
                        'complete',
                        sum(x['input_rows'] for x in per_file),
                        sum(x['accepted_rows'] for x in per_file),
                        sum(x['rejected_rows'] for x in per_file),
                        sum(x['duplicate_rows'] for x in per_file),
                        sum(x['missing_values'] for x in per_file),
                        '2.0.0',
                        json.dumps(per_file),
                        'Ingested via ClinQuery 2.0 atomic pipeline with measured execution time.',
                    ),
                )
            conn.execute("COMMIT")
            return stats
        except Exception:
            conn.execute("ROLLBACK")
            raise
    finally:
        conn.close()

def research_count(db_path: Path, threshold=5.7):
    conn=sqlite3.connect(db_path)
    try:
        # Diabetes is specified by code OR exact normalized description. Diagnosis may occur at any date.
        # Earliest metformin START date is computed before age and later-day HbA1c tests.
        q='''WITH diabetes AS (
           SELECT DISTINCT patient_key FROM conditions
           WHERE code='44054006' OR lower(trim(description))='diabetes'
        ), first_metformin AS (
           SELECT patient_key, MIN(start_date) AS first_date FROM medications
           WHERE lower(generic_name) LIKE '%metformin%' GROUP BY patient_key
        ), eligible_age AS (
           SELECT f.patient_key,f.first_date,p.birth_date,
           CAST(strftime('%Y',f.first_date) AS INTEGER)-CAST(strftime('%Y',p.birth_date) AS INTEGER)
           - (strftime('%m-%d',f.first_date)<strftime('%m-%d',p.birth_date)) AS age_at_start
           FROM first_metformin f JOIN patients p USING(patient_key)
           JOIN diabetes d USING(patient_key)
        ), qualifying AS (
           SELECT DISTINCT e.patient_key FROM eligible_age e JOIN observations o USING(patient_key)
           WHERE e.age_at_start>=18 AND o.code='4548-4' AND trim(o.unit)='%'
           AND o.value>? AND o.observation_date>e.first_date
        ) SELECT COUNT(*) FROM qualifying'''
        return conn.execute(q,(threshold,)).fetchone()[0]
    finally:
        conn.close()

def main():
    ap=argparse.ArgumentParser(description='Ingest, normalize, pseudonymize and audit ClinQuery CSV data')
    ap.add_argument('--data-dir',required=True); ap.add_argument('--db',default='clinquery.sqlite')
    ap.add_argument('--secret-file',default='.clinquery-secret')
    args=ap.parse_args(); secret_path=Path(args.secret_file)
    if secret_path.exists(): secret=secret_path.read_bytes()
    else:
        secret=os.urandom(32); secret_path.write_bytes(secret); os.chmod(secret_path,0o600)
    stats=pipeline(Path(args.data_dir),Path(args.db),secret)
    print(json.dumps({"pipeline":"complete","stats":stats,"research_count":research_count(Path(args.db))},indent=2))

if __name__=='__main__': main()
