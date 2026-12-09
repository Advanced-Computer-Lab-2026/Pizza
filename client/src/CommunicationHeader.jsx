import Icon from './ui/Icon';
import './CommunicationHeader.css';

export default function CommunicationHeader({ title, titleId, description, icon, children }) {
  return <header className="communication-header">
    <span className="communication-header-icon"><Icon name={icon} size={26} /></span>
    <div className="communication-header-copy">
      <h1 id={titleId}>{title}</h1>
      <p>{description}</p>
    </div>
    {children}
  </header>;
}
