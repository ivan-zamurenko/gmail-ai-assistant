import test from 'node:test';
import assert from 'node:assert/strict';

import { useFetch } from '../helpers/harness.js';
import { fetchPodImage, podFailureCode } from '../../src/depot/podImage.js';

const AUTHORIZE = 'https://api2.dpd.ie/common/api/authorize';
const IMAGE = 'https://papi.dpd.ie/pw/rs/mwcon/webresources/consignment/event/image/';
const AUTH = { user: 'synthetic-user', password: 'synthetic-pass', type: 'HO' };

test('POD image is fetched from the extension with exact authorize and image requests', async (testContext) => {
  const net = useFetch(testContext, [
    { method: 'POST', url: AUTHORIZE, json: { AccessToken: 'synthetic-access', TokenType: 'bearer' } },
    { method: 'POST', url: IMAGE, json: { Image: [{ ImgType: 'POD', ImgBody: '/9j/synthetic' }] } },
  ]);

  const basicAuthorization = `Basic ${globalThis.btoa('synthetic-client:synthetic-client-secret')}`;
  const result = await fetchPodImage('123456', { ...AUTH, basicAuthorization });

  assert.deepEqual(result, { image: { mime: 'image/jpeg', body: '/9j/synthetic' } });
  assert.deepEqual(net.calls.map((request) => [request.method, request.url]), [['POST', AUTHORIZE], ['POST', IMAGE]]);
  assert.equal(net.calls[0].headers.Authorization, basicAuthorization);
  assert.deepEqual(net.calls[0].body, { User: 'synthetic-user', Password: 'synthetic-pass', Type: 'HO' });
  assert.equal(net.calls[1].headers.Authorization, 'Bearer synthetic-access');
  assert.deepEqual(net.calls[1].body, { ImgType: 'POD', EventID: '123456', Original: false });
  assert.deepEqual(net.unexpected, []);
});

test('missing configuration or a malformed event id stops before any request', async (testContext) => {
  const net = useFetch(testContext, []);

  assert.deepEqual(await fetchPodImage('', AUTH), { error: 'POD event ID is missing' });
  assert.deepEqual(await fetchPodImage('12a', AUTH), { error: 'POD event ID is invalid' });
  assert.deepEqual(await fetchPodImage('123', { user: 'u' }), { error: 'POD authorization is not configured' });
  assert.deepEqual(await fetchPodImage('123', undefined), { error: 'POD authorization is not configured' });
  assert.deepEqual(net.calls, []);
  assert.deepEqual(net.unexpected, []);
});

test('POD failures return safe errors without credentials or tokens', async (testContext) => {
  useFetch(testContext, [
    { method: 'POST', url: AUTHORIZE, status: 401, json: {} },
    { method: 'POST', url: AUTHORIZE, json: {} },
    { method: 'POST', url: AUTHORIZE, json: { AccessToken: 'synthetic-access' } },
    { method: 'POST', url: IMAGE, json: { Status: 'NOT FOUND <b>', Image: [] } },
    { method: 'POST', url: AUTHORIZE, json: { AccessToken: 'synthetic-access', TokenType: 'bearer' } },
    { method: 'POST', url: IMAGE, json: { Code: 'other', Details: 'authorization Error 1', image: [], status: 'fail' } },
  ]);

  const errors = [
    await fetchPodImage('1', AUTH),
    await fetchPodImage('2', AUTH),
    await fetchPodImage('3', AUTH),
    await fetchPodImage('5', AUTH),
  ].map((result) => result.error);

  assert.deepEqual(errors, [
    'POD authorize HTTP 401',
    'POD authorization returned no access token',
    'POD image unavailable (NOTFOUNDb, 0 image records)',
    'POD image authorization rejected',
  ]);
  for (const message of errors) assert.doesNotMatch(message, /synthetic-(pass|user)|synthetic-access/);
  assert.deepEqual(errors.map(podFailureCode), ['AUTH_HTTP_401', 'AUTH_TOKEN_MISSING', 'IMAGE_UNAVAILABLE', 'IMAGE_AUTH_REJECTED']);
  assert.equal(podFailureCode('POD authorization is not configured'), 'AUTH_NOT_CONFIGURED');
  assert.equal(podFailureCode('POD event ID is missing'), 'EVENT_ID_MISSING');
  assert.equal(podFailureCode('POD event ID is invalid'), 'EVENT_ID_INVALID');
  assert.equal(podFailureCode('POD request HTTP 403'), 'IMAGE_HTTP_403');
  assert.equal(podFailureCode('POD request failed'), 'REQUEST_FAILED');
  for (const value of ['secret-token', 'POD request HTTP 401 secret-token', null, {}]) {
    assert.equal(podFailureCode(value), 'UNKNOWN');
  }
});

test('a network failure becomes a generic POD error', async (testContext) => {
  const net = useFetch(testContext, []);
  const result = await fetchPodImage('4', AUTH);
  assert.deepEqual(result, { error: 'POD request failed' });
  assert.deepEqual(net.unexpected, [{ method: 'POST', url: AUTHORIZE }]);
});
