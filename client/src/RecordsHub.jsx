import { useState } from 'react';
import Icon from './ui/Icon';
import ScheduleActivityHistory from './ScheduleActivityHistory';
import FinancialRecords from './FinancialRecords';
import './AdvisingRequests.css';
import './RecordsHub.css';

const sections = [
  { value: 'activity', label: 'Schedule activity history', icon: 'clock' },
  { value: 'financial', label: 'Extra-hours financial records', icon: 'wallet' },
];

export default function RecordsHub({ role, initialSection = 'activity', onBack }) {
  const [section, setSection] = useState(initialSection);
  const [opened, setOpened] = useState([initialSection]);

  function openSection(value) {
    setSection(value);
    setOpened(current => (current.includes(value) ? current : [...current, value]));
  }

  return <section className="records-hub staff-advising-requests" aria-label="Records">
    <div className="advising-request-switch records-hub-switch" role="group" aria-label="Record type">
      {sections.map(item => <button
        key={item.value}
        type="button"
        className="advising-request-choice"
        data-record-type={item.value}
        aria-pressed={section === item.value}
        onClick={() => openSection(item.value)}
      >
        <span className="advising-request-choice-icon"><Icon name={item.icon} size={18} /></span>
        <span>{item.label}</span>
      </button>)}
    </div>

    {opened.map(value => <div key={value} className="records-hub-panel" hidden={section !== value}>
      {value === 'activity'
        ? <ScheduleActivityHistory themed />
        : <FinancialRecords role={role} onBack={onBack} />}
    </div>)}
  </section>;
}
