import Icon from './Icon';

export default function Breadcrumbs({ items }) {
  return <nav className="breadcrumbs" aria-label="Breadcrumb">
    <ol>{items.map((item, index) => <li key={`${item.label}-${index}`}>
      {index > 0 && <Icon name="chevron" size={12}/>}
      {index === items.length - 1 ? <span aria-current="page">{item.label}</span> : <button type="button" onClick={item.onClick}>{item.label}</button>}
    </li>)}</ol>
  </nav>;
}
