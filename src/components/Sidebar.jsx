import { Link, NavLink } from 'react-router-dom'
import Icon from './Icon.jsx'
import { navigationItems } from './navigation.js'
import { INDIAN_ADMIN } from '../data/indianCities.js'
import { useAuth } from '../contexts/useAuth.js'

export default function Sidebar({ collapsed, onToggleCollapse }) {
  const { user } = useAuth()
  const name = user?.name ?? INDIAN_ADMIN.name
  const initials = user ? name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase() : INDIAN_ADMIN.initials
  const role = user ? user.role.toLowerCase().replaceAll('_', ' ') : INDIAN_ADMIN.role

  return (
    <aside className="sidebar">
      <Link className="brand" to="/" aria-label="SmartFlow home">
        <span className="brand-mark"><span /><span /><span /></span>
        <span className="brand-name">smart<span>flow</span><small>URBAN INTELLIGENCE</small></span>
      </Link>
      <div className="workspace-label">WORKSPACE</div>
      <nav className="side-nav" aria-label="Main navigation">
        {navigationItems.map((item) => (
          <NavLink key={item.path} to={item.path} end={item.path === '/'} aria-label={item.label} title={item.title} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
            <Icon name={item.icon} size={19} /><span className="nav-label">{item.label}</span>
            {item.badge && <span className="nav-live">{item.badge}</span>}
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-spacer" />
      <div className="community-card">
        <div className="community-icon"><Icon name="users" size={17} /></div>
        <div className="community-copy"><strong>City together</strong><span>Make every trip better.</span></div>
        <Icon name="chevron" size={15} className="community-arrow" />
      </div>
      <button className="profile-row" type="button">
        <span className="avatar">{initials}</span>
        <span className="profile-copy"><strong>{name}</strong><small>{role}</small></span>
        <Icon name="more" size={18} className="profile-more" />
      </button>
      <button className="collapse-button" onClick={onToggleCollapse} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}><Icon name="chevron" size={16} /></button>
    </aside>
  )
}
