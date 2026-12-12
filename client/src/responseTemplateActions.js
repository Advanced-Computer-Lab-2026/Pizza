const OBJECT_ID = /^[a-f\d]{24}$/i;

export async function deleteSavedResponseTemplate(template, {
  confirmDelete,
  deleteRequest,
  removeTemplate,
  onSuccess,
  onError
}) {
  if (!template || !OBJECT_ID.test(template.id || '')) {
    onError?.('This saved response could not be identified. Reload your templates and try again.');
    return { deleted: false, invalid: true };
  }

  try {
    const confirmed = await confirmDelete(template);
    if (!confirmed) return { deleted: false, cancelled: true };
    await deleteRequest(template.id);
    removeTemplate(template.id);
    onSuccess?.(template);
    return { deleted: true };
  } catch (error) {
    onError?.(error?.message || 'The saved response could not be deleted. Try again.');
    return { deleted: false, error };
  }
}
