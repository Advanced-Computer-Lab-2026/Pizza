import test from 'node:test';
import assert from 'node:assert/strict';
import { readWorkspaceLocation, workspaceUrl } from '../src/workspaceLocation.js';

test('reload restores the current workspace page', () => {
  for (const page of ['standardSchedules', 'courses', 'offerings', 'academicTerms', 'notifications', 'profile']) {
    const url = workspaceUrl('https://example.test/', page);
    assert.equal(readWorkspaceLocation(new URL(url, 'https://example.test').search).page, page);
  }
  assert.equal(readWorkspaceLocation('').page, 'home');
});

test('student-specific schedules preserve context and clear it when leaving', () => {
  const url = workspaceUrl('https://example.test/?page=students#main', 'advisingDraft', 'student-123');
  assert.deepEqual(readWorkspaceLocation(new URL(url, 'https://example.test').search), { page: 'advisingDraft', studentId: 'student-123' });
  assert.equal(workspaceUrl(`https://example.test${url}`, 'courses'), '/?page=courses#main');
  assert.equal(workspaceUrl(`https://example.test${url}`, 'home'), '/#main');
});

test('OAuth and payment returns retain their existing destination priority', () => {
  assert.equal(readWorkspaceLocation('?page=courses&google_calendar=connected').page, 'weeklySchedule');
  assert.equal(readWorkspaceLocation('?page=courses&payment_request=' + 'a'.repeat(24)).page, 'advisingRequests');
  assert.equal(workspaceUrl('https://example.test/?payment_request=abc&other=value#main', 'advisingRequests'), '/?payment_request=abc&other=value&page=advisingRequests#main');
});

test('appointments opens the availability section from both saved links and old bookmarks', () => {
  const url = workspaceUrl('https://example.test/?page=advisorAvailability', 'advisorAppointments', '', 'availability');
  assert.equal(url, '/?page=advisorAppointments&appointmentSection=availability');
  const location = { page: 'advisorAppointments', studentId: '', appointmentSection: 'availability' };
  assert.deepEqual(readWorkspaceLocation(new URL(url, 'https://example.test').search), location);
  assert.deepEqual(readWorkspaceLocation('?page=advisorAvailability'), location);
  assert.equal(workspaceUrl(`https://example.test${url}`, 'advisorAppointments', '', 'agenda'), '/?page=advisorAppointments');
  assert.equal(workspaceUrl(`https://example.test${url}`, 'home', '', 'availability'), '/');
});
