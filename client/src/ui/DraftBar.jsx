import ActionButton from './ActionButton';
import Icon from './Icon';
import { askToConfirm, showToast } from './feedback';

export default function DraftBar({ controller, value, onRestore, disabled = false }) {
  return <div className="draft-bar">
    <div className="draft-bar-copy"><Icon name="save" /><span><strong>{controller.draft ? 'A saved draft is available' : 'Pick up where you left off'}</strong><small>{controller.draft ? `Saved ${new Date(controller.draft.savedAt).toLocaleString()} · on this device only` : 'Save a local draft before leaving. Submit the form to apply changes.'}</small></span></div>
    <div className="draft-bar-actions">
      <ActionButton type="button" className="secondary" disabled={disabled} onClick={() => controller.save(value)}>Save draft</ActionButton>
      {controller.draft && <><ActionButton type="button" className="secondary" disabled={disabled} onClick={async () => {
        if (!await askToConfirm('Replace the current form values with your saved local draft?', { title: 'Restore saved draft' })) return;
        onRestore(controller.draft.value); showToast('Draft restored. Review it before submitting.', 'info');
      }}>Restore draft</ActionButton><ActionButton type="button" className="text-button" disabled={disabled} onClick={async () => {
        if (await askToConfirm('Remove this local draft from this device?', { title: 'Discard saved draft', destructive: true })) controller.clear();
      }}>Discard draft</ActionButton></>}
    </div>
  </div>;
}
