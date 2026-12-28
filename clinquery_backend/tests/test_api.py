import sqlite3
from fastapi.testclient import TestClient
from app import api

client = TestClient(api.app)

def test_impossible_date_is_rejected_by_api():
    r = client.post('/api/security/validate', json={'test':'impossible_date','value':'2026-02-31'})
    assert r.status_code == 200 and r.json()['passed'] is True

def test_wrong_hba1c_unit_is_rejected_by_api():
    r = client.post('/api/security/validate', json={'test':'wrong_unit','unit':'mmol/mol'})
    assert r.status_code == 200 and r.json()['passed'] is True

def test_small_aggregate_uses_suppression_policy():
    r = client.post('/api/security/validate', json={'test':'small_count'})
    assert r.status_code == 200 and r.json()['passed'] is True

def test_unknown_pseudonymous_patient_has_no_parent(tmp_path, monkeypatch):
    db=tmp_path/'test.sqlite'
    con=sqlite3.connect(db); con.execute('CREATE TABLE patients(patient_key TEXT PRIMARY KEY,birth_date TEXT)'); con.commit(); con.close()
    monkeypatch.setattr(api,'DB',db)
    r=client.post('/api/security/validate',json={'test':'unknown_patient','value':'PATIENT-UNKNOWN-TEST'})
    assert r.status_code == 200 and r.json()['passed'] is True

def test_multipart_ingestion_builds_database(tmp_path, monkeypatch):
    db=tmp_path/'ingested.sqlite'; secret=tmp_path/'.secret'
    monkeypatch.setattr(api,'DB',db); monkeypatch.setattr(api,'SECRET_FILE',secret)
    files={
      'patients':('patients.csv','Id,BIRTHDATE,GENDER,RACE,ETHNICITY\nP1,2000-01-01,F,White,Non-Hispanic\n','text/csv'),
      'conditions':('conditions.csv','START,PATIENT,CODE,DESCRIPTION\n2023-01-01,P1,44054006,Diabetes\n','text/csv'),
      'medications':('medications.csv','START,PATIENT,DESCRIPTION,CODE\n2024-01-01,P1,Metformin 500 MG,123\n','text/csv'),
      'observations':('observations.csv','DATE,PATIENT,CODE,VALUE,UNITS,DESCRIPTION\n2024-01-02,P1,4548-4,6.1,%,HbA1c\n','text/csv'),
    }
    r=client.post('/api/ingest',files=files)
    assert r.status_code==200 and r.json()['pipeline_status']=='complete'
    overview=client.get('/api/overview').json()
    assert overview['patient_count']==1 and overview['total_input_rows']==4

def test_health_distinguishes_api_and_database_readiness(tmp_path, monkeypatch):
    missing=tmp_path/'missing.sqlite'
    monkeypatch.setattr(api,'DB',missing)
    r=client.get('/health')
    assert r.status_code==200 and r.json()['status']=='ok' and r.json()['database_ready'] is False
    assert client.get('/api/overview').status_code==503
    empty=tmp_path/'empty.sqlite'; empty.write_bytes(b'')
    monkeypatch.setattr(api,'DB',empty)
    r=client.get('/health')
    assert r.status_code==200 and r.json()['status']=='ok' and r.json()['database_ready'] is False
    assert client.get('/api/overview').status_code==503

def test_malformed_date_with_trailing_garbage_rejected():
    r=client.post('/api/security/validate',json={'test':'impossible_date','value':'2026-02-15garbage'})
    assert r.status_code==200 and r.json()['passed'] is True

def test_small_count_respects_provided_value():
    r_small=client.post('/api/security/validate',json={'test':'small_count','value':'4'})
    assert r_small.status_code==200 and r_small.json()['passed'] is True
    assert '4' in r_small.json()['message']
    r_large=client.post('/api/security/validate',json={'test':'small_count','value':'15'})
    assert r_large.status_code==200 and r_large.json()['passed'] is False
    assert '15' in r_large.json()['message']
    r_bad=client.post('/api/security/validate',json={'test':'small_count','value':'abc'})
    assert r_bad.status_code==400

def test_ingest_rejects_missing_wrong_empty_and_invalid_schema_preserving_existing_db(tmp_path, monkeypatch):
    db=tmp_path/'ingested.sqlite'; secret=tmp_path/'.secret'
    monkeypatch.setattr(api,'DB',db); monkeypatch.setattr(api,'SECRET_FILE',secret)
    good={
      'patients':('patients.csv','Id,BIRTHDATE,GENDER,RACE,ETHNICITY\nP1,2000-01-01,F,White,Non-Hispanic\n','text/csv'),
      'conditions':('conditions.csv','START,PATIENT,CODE,DESCRIPTION\n2023-01-01,P1,44054006,Diabetes\n','text/csv'),
      'medications':('medications.csv','START,PATIENT,DESCRIPTION,CODE\n2024-01-01,P1,Metformin 500 MG,123\n','text/csv'),
      'observations':('observations.csv','DATE,PATIENT,CODE,VALUE,UNITS,DESCRIPTION\n2024-01-02,P1,4548-4,6.1,%,HbA1c\n','text/csv'),
    }
    assert client.post('/api/ingest',files=good).status_code==200
    # Missing file
    partial={k:v for k,v in good.items() if k!='observations'}
    assert client.post('/api/ingest',files=partial).status_code==422
    # Wrong filename
    wrong=dict(good); wrong['patients']=('patient_wrong.csv',good['patients'][1],'text/csv')
    assert client.post('/api/ingest',files=wrong).status_code==400
    # Empty file
    empty=dict(good); empty['patients']=('patients.csv','','text/csv')
    assert client.post('/api/ingest',files=empty).status_code==400
    # Invalid CSV schema must fail with 422 AND preserve the previous DB
    bad_schema=dict(good); bad_schema['patients']=('patients.csv','foo,bar\n1,2\n','text/csv')
    assert client.post('/api/ingest',files=bad_schema).status_code==422
    overview=client.get('/api/overview').json()
    assert overview['patient_count']==1 and overview['total_input_rows']==4

def test_research_query_enforces_fixed_dimensions_and_small_count_suppression(tmp_path, monkeypatch):
    db=tmp_path/'small.sqlite'; secret=tmp_path/'.secret'
    monkeypatch.setattr(api,'DB',db); monkeypatch.setattr(api,'SECRET_FILE',secret)
    files={
      'patients':('patients.csv','Id,BIRTHDATE,GENDER,RACE,ETHNICITY\nP1,2000-01-01,F,White,Non-Hispanic\n','text/csv'),
      'conditions':('conditions.csv','START,PATIENT,CODE,DESCRIPTION\n2023-01-01,P1,44054006,Diabetes\n','text/csv'),
      'medications':('medications.csv','START,PATIENT,DESCRIPTION,CODE\n2024-01-01,P1,Metformin 500 MG,123\n','text/csv'),
      'observations':('observations.csv','DATE,PATIENT,CODE,VALUE,UNITS,DESCRIPTION\n2024-01-02,P1,4548-4,6.1,%,HbA1c\n','text/csv'),
    }
    assert client.post('/api/ingest',files=files).status_code==200
    # Alternate threshold blocked with 400
    assert client.post('/api/research/count',json={'hba1c_threshold':6.5}).status_code==400
    # Valid fixed query with count=1 (<10) suppressed with 403
    assert client.post('/api/research/count',json={'hba1c_threshold':5.7}).status_code==403
