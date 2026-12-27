import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import Icon from './Icon.jsx'
import { navigationItems } from './navigation.js'
import { useCity } from '../contexts/CityContext.jsx'
import { formatIndianDate } from '../data/indianCities.js'
import { useTrafficSimulation } from '../pages/TrafficSimulator.jsx'
import { useAuth } from '../contexts/useAuth.js'
import AuthDialog from './AuthDialog.jsx'
import './AuthDialog.css'

export default function Header() {
  const [cityOpen, setCityOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const { city, cities, setCity } = useCity()
  const { state: simulation } = useTrafficSimulation()
  const { user } = useAuth()
  const { pathname } = useLocation()
  const pageTitle = navigationItems.find((item) => item.path === pathname)?.title ?? 'Overview Dashboard'
  const activeAlertCount = Object.values(simulation.proximityAlerts).filter((alert) => alert.active).length

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="breadcrumb"><span>City operations</span><Icon name="chevron" size={14} /><strong>{pageTitle}</strong></div>
        <div className="mobile-brand"><span className="brand-mark"><span /><span /><span /></span> smart<span>flow</span></div>
      </div>
      <div className="topbar-actions">
        <div className="city-select-wrap">
          <button className="city-select" type="button" onClick={() => setCityOpen(!cityOpen)} aria-expanded={cityOpen} aria-label={`Select city, current city ${city.name}`}>
            <span className="city-pin"><Icon name="pin" size={16} /></span><span className="city-copy"><strong>{city.name}</strong><small>{city.state}, India</small></span><Icon name="down" size={14} />
          </button>
          {cityOpen && <div className="city-menu" role="menu" aria-label="Select demonstration city">{cities.map((option) => <button type="button" role="menuitemradio" aria-checked={option.id === city.id} key={option.id} onClick={() => { setCity(option.id); setCityOpen(false) }}>{option.name}<span>{option.id === city.id ? '✓' : ''}</span></button>)}</div>}
        </div>
        <div className="weather-pill" title={`Simulated weather · ${city.weather.advisory}`}><Icon name="sun" size={18} /><span><strong>{city.weather.temperatureC}°C</strong><small>{city.weather.condition}</small></span><i /></div>
        <span className="simulation-stamp" title={`${city.dataLabel} · India Standard Time`}><strong>SIMULATED</strong><small>{formatIndianDate()} · IST</small></span>
        <div className="notification-center-wrap">
          <button className="icon-button notification-button" type="button" aria-label={`Notifications${activeAlertCount ? `, ${activeAlertCount} active emergency alerts` : ''}`} aria-expanded={notificationsOpen} onClick={() => setNotificationsOpen((open) => !open)}>
            <Icon name="bell" size={19} />{simulation.notifications.length > 0 && <span />}
            {activeAlertCount > 0 && <b className="notification-count">{activeAlertCount}</b>}
          </button>
          {notificationsOpen && <section className="notification-center" aria-label="Notification centre">
            <div className="notification-center-heading"><span><strong>Notifications</strong><small>Simulated road and emergency events</small></span><button type="button" onClick={() => setNotificationsOpen(false)} aria-label="Close notifications"><Icon name="close" size={15} /></button></div>
            <div className="notification-center-list">
              {simulation.notifications.length > 0
                ? simulation.notifications.slice(0, 8).map((notification) => <article className={`notification-entry notification-${notification.kind}`} key={notification.id}>
                  <Icon name={notification.kind === 'clearance' ? 'check' : notification.kind === 'road' ? 'route' : 'ambulance'} size={16} />
                  <span><strong>{notification.title}</strong><small>{notification.detail}</small><time>{notification.time}</time></span>
                </article>)
                : <div className="notification-empty">No simulated road or emergency notifications yet.</div>}
            </div>
          </section>}
        </div>
        <button className="top-avatar" type="button" aria-label={user ? `Account: ${user.name}` : 'Sign in or register'} title={user ? user.name : 'Sign in or register'} onClick={() => setAccountOpen(true)}>
          {user ? user.name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase() : 'AS'}
        </button>
      </div>
      {accountOpen && <AuthDialog onClose={() => setAccountOpen(false)} />}
    </header>
  )
}
