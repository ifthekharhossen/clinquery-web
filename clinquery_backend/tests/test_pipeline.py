from datetime import date
from app.pipeline import day, pseudonym

def test_calendar_date_only():
    assert day('2011-09-15T09:16:56Z') == '2011-09-15'

def test_impossible_date_rejected():
    assert day('2025-02-30') is None

def test_stable_pseudonym_and_namespace_separation():
    secret=b'test-secret'
    assert pseudonym(secret,'patient','abc') == pseudonym(secret,'patient','abc')
    assert pseudonym(secret,'patient','abc') != pseudonym(secret,'encounter','abc')

import csv
import sqlite3
from pathlib import Path
from app.pipeline import pipeline

def write_csv(path, headers, rows):
    with path.open('w', newline='', encoding='utf-8') as f:
        w=csv.DictWriter(f,fieldnames=headers); w.writeheader(); w.writerows(rows)

def test_pipeline_rejects_bad_date_unknown_patient_and_noncanonical_unit(tmp_path):
    data=tmp_path/'input'; data.mkdir()
    pid='original-patient-id'
    write_csv(data/'patients.csv',['Id','BIRTHDATE'],[{'Id':pid,'BIRTHDATE':'1980-01-01'}])
    write_csv(data/'conditions.csv',['START','STOP','PATIENT','ENCOUNTER','CODE','DESCRIPTION'],[])
    write_csv(data/'medications.csv',['START','STOP','PATIENT','PAYER','ENCOUNTER','CODE','DESCRIPTION','BASE_COST','PAYER_COVERAGE','DISPENSES','TOTALCOST','REASONCODE','REASONDESCRIPTION'],[])
    write_csv(data/'observations.csv',['DATE','PATIENT','ENCOUNTER','CODE','DESCRIPTION','VALUE','UNITS','TYPE'],[
        {'DATE':'2020-02-30','PATIENT':pid,'CODE':'4548-4','VALUE':'6.1','UNITS':'%','DESCRIPTION':'HbA1c'},
        {'DATE':'2020-02-01','PATIENT':'unknown-id','CODE':'4548-4','VALUE':'6.1','UNITS':'%','DESCRIPTION':'HbA1c'},
        {'DATE':'2020-02-01','PATIENT':pid,'CODE':'33914-3','VALUE':'90','UNITS':'mL/min','DESCRIPTION':'eGFR'},
    ])
    db=tmp_path/'test.sqlite'
    stats=pipeline(data,db,b'test-secret')
    assert stats['observations.csv'][2] == 3
    con=sqlite3.connect(db)
    reasons={r[0]:r[1] for r in con.execute('SELECT reason,COUNT(*) FROM audit GROUP BY reason')}
    con.close()
    assert reasons['missing or impossible date'] == 1
    assert reasons['unknown or missing patient reference'] == 1
    assert reasons['non-equivalent eGFR unit mL/min; indexed unit required for this LOINC'] == 1

def test_duplicate_patients_and_duplicate_missing_obs_values_not_double_counted(tmp_path):
    data=tmp_path/'dup'; data.mkdir()
    write_csv(data/'patients.csv',['Id','BIRTHDATE','GENDER','RACE','ETHNICITY'],[
        {'Id':'P1','BIRTHDATE':'1980-01-01','GENDER':'F','RACE':'White','ETHNICITY':'Non-Hispanic'},
        {'Id':'P1','BIRTHDATE':'1980-01-01','GENDER':'F','RACE':'White','ETHNICITY':'Non-Hispanic'},
    ])
    write_csv(data/'conditions.csv',['START','STOP','PATIENT','ENCOUNTER','CODE','DESCRIPTION'],[])
    write_csv(data/'medications.csv',['START','STOP','PATIENT','PAYER','ENCOUNTER','CODE','DESCRIPTION','BASE_COST','PAYER_COVERAGE','DISPENSES','TOTALCOST','REASONCODE','REASONDESCRIPTION'],[])
    obs_row={'DATE':'2020-02-01','PATIENT':'P1','ENCOUNTER':'E1','CODE':'9999-9','DESCRIPTION':'Text note','VALUE':'positive','UNITS':'','TYPE':'text'}
    write_csv(data/'observations.csv',['DATE','PATIENT','ENCOUNTER','CODE','DESCRIPTION','VALUE','UNITS','TYPE'],[obs_row,obs_row])
    stats=pipeline(data,tmp_path/'dup.sqlite',b'test-secret')
    assert stats['patients.csv']==(2,1,0,1,0)
    assert stats['observations.csv']==(2,1,0,1,1)

def test_malformed_date_suffix_rejected():
    assert day('2025-02-15garbage') is None
