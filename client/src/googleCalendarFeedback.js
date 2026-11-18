export function googleCalendarError(result) {
  if (result === 'missing_permissions') {
    return 'Google Calendar access was not granted. Connect again and select the Calendar permission checkbox on Google\'s consent screen before continuing.';
  }
  return result === 'error' ? 'Google Calendar connection could not be completed. Please try again.' : '';
}
