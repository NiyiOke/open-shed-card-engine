import test from 'node:test';
import assert from 'node:assert/strict';
import { isPermittedTool } from './permission.mjs';
test('permits the documented read-only rule lookup', () => assert.equal(isPermittedTool('lookup_rule'), true));
test('denies execution of a move', () => assert.equal(isPermittedTool('execute_move'), false));
test('denies an unknown tool as well as a known forbidden one', () => assert.equal(isPermittedTool('delete_game'), false));
