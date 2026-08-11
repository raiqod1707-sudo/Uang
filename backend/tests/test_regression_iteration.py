import os, uuid, requests, pytest
BASE_URL = os.environ.get('EXPO_BACKEND_URL') or 'https://money-vault-87.preview.emergentagent.com'
BASE_URL = BASE_URL.rstrip('/')

@pytest.fixture(scope='module')
def user():
    s=requests.Session(); email=f'TEST_{uuid.uuid4().hex[:10]}@example.com'; password='Testpass123!'
    r=s.post(f'{BASE_URL}/api/auth/register',json={'name':'TEST User','email':email,'password':password}); assert r.status_code==200, r.text
    token=r.json().get('dev_verification_token'); assert token
    assert s.post(f'{BASE_URL}/api/auth/verify',json={'token':token}).status_code==200
    r=s.post(f'{BASE_URL}/api/auth/login',json={'email':email,'password':password}); assert r.status_code==200
    return s, r.json()['token'], email, password

def test_health():
    r=requests.get(f'{BASE_URL}/api/'); assert r.status_code==200 and r.json()['message']

def test_auth_and_me(user):
    s,t,_,_=user; r=s.get(f'{BASE_URL}/api/me',headers={'Authorization':f'Bearer {t}'}); assert r.status_code==200 and r.json()['name']=='TEST User'

def test_transaction_balance_limit(user):
    s,t,_,_=user; h={'Authorization':f'Bearer {t}'}
    for p in [
      {'kind':'income','amount':100000,'category':'TEST Salary','note':'x','date':'2026-01-10'},
      {'kind':'expense','amount':25000,'category':'TEST Food','note':'x','date':'2026-01-11'},
      {'kind':'limit','amount':50000,'category':'TEST Budget','note':'x','date':'2026-01-01'}]:
      r=s.post(f'{BASE_URL}/api/transactions',json=p,headers=h); assert r.status_code==200 and r.json()['category']==p['category']
    d=s.get(f'{BASE_URL}/api/dashboard',headers=h); assert d.status_code==200; x=d.json()['summary']; assert x['balance']==75000 and x['limit']==50000

def test_position_bill_isolation(user):
    s,t,_,_=user; h={'Authorization':f'Bearer {t}'}
    p=s.post(f'{BASE_URL}/api/positions',json={'name':'TEST Travel'},headers=h); assert p.status_code==200
    b=s.post(f'{BASE_URL}/api/bills',json={'name':'TEST Rent','amount':100000,'due_day':1},headers=h); assert b.status_code==200
    d=s.get(f'{BASE_URL}/api/dashboard',headers=h).json(); assert 'TEST Travel' in d['positions'] and any(x['name']=='TEST Rent' for x in d['bills'])
