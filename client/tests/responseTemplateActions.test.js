import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteSavedResponseTemplate } from '../src/responseTemplateActions.js';

const template = { id: 'aaaaaaaaaaaaaaaaaaaaaaaa', title: 'Welcome', body: 'Hello there' };

test('saved response deletion confirms, requests removal, and updates only the selected item', async () => {
  const templates = [template, { ...template, id: 'bbbbbbbbbbbbbbbbbbbbbbbb', title: 'Other' }];
  const calls = [];
  const result = await deleteSavedResponseTemplate(template, {
    confirmDelete: async item => { calls.push(['confirm', item.id]); return true; },
    deleteRequest: async id => { calls.push(['request', id]); },
    removeTemplate: id => { calls.push(['remove', id]); templates.splice(templates.findIndex(item => item.id === id), 1); },
    onSuccess: item => calls.push(['success', item.id]),
    onError: message => calls.push(['error', message])
  });

  assert.deepEqual(result, { deleted: true });
  assert.deepEqual(calls, [
    ['confirm', template.id], ['request', template.id], ['remove', template.id], ['success', template.id]
  ]);
  assert.deepEqual(templates.map(item => item.title), ['Other']);
});

test('cancelling confirmation leaves the template untouched and makes no request', async () => {
  const calls = [];
  const result = await deleteSavedResponseTemplate(template, {
    confirmDelete: async () => false,
    deleteRequest: async id => calls.push(['request', id]),
    removeTemplate: id => calls.push(['remove', id]),
    onError: message => calls.push(['error', message])
  });

  assert.deepEqual(result, { deleted: false, cancelled: true });
  assert.deepEqual(calls, []);
});

test('invalid template IDs are reported without opening confirmation or calling the API', async () => {
  const calls = [];
  const result = await deleteSavedResponseTemplate({ ...template, id: '../other' }, {
    confirmDelete: async () => { calls.push('confirm'); return true; },
    deleteRequest: async () => calls.push('request'),
    removeTemplate: () => calls.push('remove'),
    onError: message => calls.push(message)
  });

  assert.equal(result.invalid, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /could not be identified/i);
});

test('delete API errors are shown and keep the template in the list', async () => {
  const errors = [];
  let removed = false;
  const result = await deleteSavedResponseTemplate(template, {
    confirmDelete: async () => true,
    deleteRequest: async () => { throw new Error('Delete failed. Try again.'); },
    removeTemplate: () => { removed = true; },
    onSuccess: () => assert.fail('a failed delete must not report success'),
    onError: message => errors.push(message)
  });

  assert.equal(result.deleted, false);
  assert.equal(removed, false);
  assert.deepEqual(errors, ['Delete failed. Try again.']);
});
