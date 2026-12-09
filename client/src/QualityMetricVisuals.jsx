import Icon from './ui/Icon';
import './ScheduleQuality.css';

const icons = {
  preferenceSatisfaction: 'check',
  idleGaps: 'clock',
  dailyWorkloadBalance: 'grid',
  campusDays: 'calendar',
  compactness: 'filter'
};

export function QualityMetricIcon({ metric }) {
  return <span className="quality-metric-icon"><Icon name={icons[metric] || 'check'} size={18} /></span>;
}

export function QualityMeter({ value, label, unit = '/100' }) {
  const bounded = Math.max(0, Math.min(100, value));
  return <div className="quality-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100}
    aria-valuenow={bounded} aria-valuetext={`${value}${unit}`}>
    <span style={{ width: `${bounded}%` }} />
  </div>;
}
