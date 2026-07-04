import { describe, it, expect } from 'vitest';
import { SwaggerAdapter } from '../../src/generation/plugins/swaggerAdapter.js';
const VALID_SWAGGER_JSON = `{
  "swagger": "2.0",
  "info": {
    "title": "Test Swagger API",
    "version": "1.0.0",
    "description": "A test Swagger 2.0 API spec"
  },
  "host": "api.example.com",
  "basePath": "/v1",
  "schemes": ["https"],
  "paths": {
    "/users": {
      "get": {
        "operationId": "getUsers",
        "summary": "Get all users",
        "responses": {
          "200": {
            "description": "Successful operation"
          }
        }
      },
      "post": {
        "operationId": "createUser",
        "summary": "Create a new user",
        "parameters": [
          {
            "name": "body",
            "in": "body",
            "required": true,
            "schema": {
              "type": "object",
              "properties": {
                "name": {
                  "type": "string"
                }
              }
            }
          }
        ],
        "responses": {
          "201": {
            "description": "User created"
          }
        }
      }
    }
  }
}`;
const INVALID_SWAGGER_JSON = `{
  "swagger": "3.0",
  "info": {
    "title": "Invalid version"
  },
  "paths": {}
}`;
describe('SwaggerAdapter', () => {
    const adapter = new SwaggerAdapter();
    describe('validateInput', () => {
        it('validates a correct Swagger 2.0 spec', async () => {
            const res = await adapter.validateInput(VALID_SWAGGER_JSON, 'application/json');
            expect(res.valid).toBe(true);
            expect(res.errors).toHaveLength(0);
        });
        it('rejects a spec with invalid version', async () => {
            const res = await adapter.validateInput(INVALID_SWAGGER_JSON, 'application/json');
            expect(res.valid).toBe(false);
            expect(res.errors).toContainEqual(expect.stringContaining('Expected swagger: "2.x"'));
        });
    });
    describe('extractEndpoints', () => {
        it('extracts raw operation objects', async () => {
            const endpoints = await adapter.extractEndpoints(VALID_SWAGGER_JSON);
            expect(endpoints).toHaveLength(2);
            expect(endpoints[0]).toMatchObject({
                path: '/users',
                method: 'get',
                operationId: 'getUsers',
            });
        });
    });
    describe('produceToolDescriptors', () => {
        it('converts Swagger operations to EndpointDefinitions', async () => {
            const endpoints = await adapter.produceToolDescriptors(VALID_SWAGGER_JSON);
            expect(endpoints).toHaveLength(2);
            const getEp = endpoints.find(e => e.method === 'GET');
            expect(getEp).toBeDefined();
            expect(getEp.operationId).toBe('getUsers');
            expect(getEp.summary).toBe('Get all users');
            const postEp = endpoints.find(e => e.method === 'POST');
            expect(postEp).toBeDefined();
            expect(postEp.operationId).toBe('createUser');
            expect(postEp.requestBody).toBeDefined();
            expect(postEp.requestBody.content['application/json'].schema).toBeDefined();
        });
    });
});
//# sourceMappingURL=swaggerAdapter.test.js.map