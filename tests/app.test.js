const request = require('supertest');
const app = require('../../src/app');

describe('Health Check API', () => {
  it('should return 200 OK and status ok', async () => {
    const res = await request(app).get('/health');
    expect(res.statusCode).toEqual(200);
    expect(res.body.status).toEqual('ok');
    expect(res.body.services).toBeDefined();
  });
});
