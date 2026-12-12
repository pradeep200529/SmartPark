import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Navigate, NavLink, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import './App.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';
const api = axios.create({ baseURL: API_URL });
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('smartpark_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  else delete config.headers.Authorization;
  return config;
});
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const message = error.response?.data?.message;
    const authFailure = error.response?.status === 401 && (
      message === 'Invalid or expired token'
      || message === 'Authentication required'
      || message === 'Account is unavailable'
    );
    if (authFailure) {
      localStorage.removeItem('smartpark_token');
      localStorage.removeItem('smartpark_user');
      const loginPath = window.location.pathname.startsWith('/admin') ? '/admin-login' : '/login';
      if (window.location.pathname !== loginPath) window.location.assign(loginPath);
    }
    return Promise.reject(error);
  }
);
const localDateString = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const localTimeString = (date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
const CAMPUS_ZONES = ['North Zone', 'South Zone', 'East Zone', 'West Zone'];
const getCampusZone = (slot) => slot.zone || CAMPUS_ZONES.find(zone => String(slot.location||'').toLowerCase().includes(zone.split(' ')[0].toLowerCase())) || '';
const getDurationLabel = (booking) => {
  const storedDuration = Number(booking.priceBreakdown?.durationHours);
  if (storedDuration > 0) return `${storedDuration}h`;
  const [startHours, startMinutes] = booking.startTime.split(':').map(Number);
  const [endHours, endMinutes] = booking.endTime.split(':').map(Number);
  const duration = ((endHours * 60 + endMinutes) - (startHours * 60 + startMinutes)) / 60;
  return `${Number(duration.toFixed(2))}h`;
};
const getReservationDefaults = () => {
  const now=new Date();
  const today=localDateString(now);
  const start=new Date(now);
  start.setMinutes(0,0,0);
  start.setHours(start.getHours()+1);
  if(localDateString(start)!==today){
    const tomorrow=new Date(now);
    tomorrow.setDate(tomorrow.getDate()+1);
    return {bookingDate:localDateString(tomorrow),startTime:'09:00',endTime:'10:00',vehicleNumber:''};
  }
  const end=new Date(start.getTime()+60*60*1000);
  return {
    bookingDate:today,
    startTime:localTimeString(start),
    endTime:localDateString(end)===today?localTimeString(end):'23:59',
    vehicleNumber:''
  };
};

const loadRazorpay = () => new Promise((resolve, reject) => {
  if (window.Razorpay) return resolve();
  const script = document.createElement('script');
  script.src = 'https://checkout.razorpay.com/v1/checkout.js';
  script.onload = resolve;
  script.onerror = () => reject(new Error('Unable to load Razorpay checkout'));
  document.body.appendChild(script);
});

function PayButton({ orderPath, onPaid, label = 'Pay now' }) {
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const pay=async()=>{
    setLoading(true);setError('');
    try{
      const {data:order}=await api.post(orderPath);
      await loadRazorpay();
      const checkout=new window.Razorpay({
        key:order.keyId,order_id:order.orderId,amount:order.amount,currency:order.currency,
        name:order.name,description:order.description,prefill:order.prefill,
        handler:async response=>{
          try{await api.post('/payments/verify',response);await onPaid?.()}
          catch(e){setError(e.response?.data?.message||'Payment verification failed')}
          finally{setLoading(false)}
        },
        modal:{ondismiss:()=>setLoading(false)}
      });
      checkout.on('payment.failed',async response=>{
        try{await api.post('/payments/failed',{orderId:order.orderId,paymentId:response.error?.metadata?.payment_id})}
        catch(e){setError(e.response?.data?.message||'Unable to record failed payment')}
        setLoading(false);
      });
      checkout.open();
    }catch(e){setError(e.response?.data?.message||e.message||'Unable to start payment');setLoading(false)}
  };
  return <div className="pay-control"><button type="button" className="table-btn pay-button" onClick={pay} disabled={loading}>{loading?'Opening...':label}</button>{error&&<small className="inline-error">{error}</small>}</div>;
}

const AuthContext = createContext(null);
function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const storedUser = localStorage.getItem('smartpark_user');
      return storedUser ? JSON.parse(storedUser) : null;
    } catch {
      localStorage.removeItem('smartpark_user');
      return null;
    }
  });
  const [token, setToken] = useState(() => localStorage.getItem('smartpark_token'));
  const login = (data) => {
    localStorage.setItem('smartpark_token', data.token);
    localStorage.setItem('smartpark_user', JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
  };
  const logout = () => {
    localStorage.removeItem('smartpark_token');
    localStorage.removeItem('smartpark_user');
    delete api.defaults.headers.common.Authorization;
    setToken(null);
    setUser(null);
  };
  return <AuthContext.Provider value={{ user, token, login, logout }}>{children}</AuthContext.Provider>;
}
const useAuth = () => useContext(AuthContext);

function Protected({ children, adminOnly = false }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (adminOnly && user.role !== 'admin') return <Navigate to="/dashboard" replace />;
  return children;
}

function Logo() {
  return <div className="logo"><span className="logo-mark">P</span><span>Smart<span>Park</span></span></div>;
}

const iconPaths = {
  overview: <><path d="m3 10 9-7 9 7"/><path d="M5 9v11h14V9M9 20v-6h6v6"/></>,
  slots: <><path d="M4 5h16v14H4z"/><path d="M9 19v-8a3 3 0 0 1 6 0v8M7 15h10"/></>,
  map: <><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15m6-12v15"/></>,
  bookings: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M7 14h2l1.5 2 3-4H17"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></>,
  payments: <><rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></>,
  pass: <><path d="M4 5h16v14H4z"/><path d="M8 9h8M8 13h5m5 3 2 2"/></>,
  notifications: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></>,
  feedback: <><path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 21l1.8-4.8A8.5 8.5 0 1 1 21 11.5Z"/><path d="M8 12h.01M12 12h.01M16 12h.01"/></>,
  profile: <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
  logout: <><path d="M10 17l5-5-5-5m5 5H3"/><path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></>,
  reports: <><path d="M4 19V5m0 14h17"/><path d="m7 15 4-4 3 2 6-7"/></>,
  pricing: <><path d="M12 2v20m5-16H9a3 3 0 0 0 0 6h6a3 3 0 0 1 0 6H6"/></>,
  search: <><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  megaphone: <><path d="m3 11 18-5v12L3 13v-2Z"/><path d="M11 15v4a2 2 0 0 1-2 2H7l-2-8M21 10v4"/></>,
  trash: <><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6"/><path d="M10 10v6m4-6v6"/></>,
  check: <path d="m5 12 4 4L19 6"/>,
  scan: <><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2m4 0v2m-6 2h3m2 2v-3"/></>,
  menu: <><path d="M4 6h16M4 12h16M4 18h16"/></>,
  collapse: <><path d="m15 18-6-6 6-6"/><path d="M20 4v16"/></>,
  chevron: <path d="m6 9 6 6 6-6"/>,
  settings: <><circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.5.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.5-.9l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-1.8l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.5-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.5.9l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 1.8Z"/></>,
  car: <><path d="M5 11l1.5-5h11l1.5 5"/><path d="M3 11h18v7H3zM6 18v2m12-2v2"/><circle cx="7" cy="15" r="1"/><circle cx="17" cy="15" r="1"/></>,
  activity: <><path d="M3 12h4l3-8 4 16 3-8h4"/></>,
  arrow: <><path d="M5 12h14m-6-6 6 6-6 6"/></>
};

function Icon({ name, size = 18 }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{iconPaths[name] || iconPaths.overview}</svg>;
}

function PublicNav() {
  const { user, logout } = useAuth();
  return <nav className="public-nav">
    <Logo />
    <div className="nav-links">
      <a href="#features">Features</a>
      <a href="#how">How it works</a>
      {user ? <NavLink className="btn primary small" to={user.role === 'admin' ? '/admin' : '/dashboard'}>Dashboard</NavLink> :
        <><NavLink className="btn ghost small" to="/login">Login</NavLink><NavLink className="btn primary small" to="/register">Register</NavLink></>}
      {user && <button className="btn ghost small" onClick={logout}>Logout</button>}
    </div>
  </nav>;
}

function Home() {
  return <>
    <PublicNav />
    <main>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">SMART CAMPUS PARKING</span>
          <h1>Park smarter.<br /><em>Move faster.</em></h1>
          <p>Reserve your campus parking slot in seconds, avoid congestion, and get guaranteed parking when you arrive.</p>
          <div className="hero-actions"><NavLink className="btn primary" to="/register">Reserve a slot <span>→</span></NavLink><NavLink className="btn ghost" to="/login">Student login</NavLink></div>
          <div className="hero-metrics"><div><b>24/7</b><span>Slot access</span></div><div><b>Live</b><span>Availability</span></div><div><b>Fast</b><span>Reservations</span></div></div>
        </div>
        <div className="parking-visual" aria-label="Parking slot preview">
          <div className="visual-header"><span>Campus North</span><b>Live slot availability</b></div>
          <div className="parking-grid">{['A1','A2','A3','A4','A5','A6','A7','A8'].map((n,i) => <div className={`parking-preview ${i===1||i===5?'occupied':i===3?'reserved':''}`} key={n}><span>{n}</span><div className="car">▰<br/>▰</div></div>)}</div>
        </div>
      </section>
      <section className="features" id="features">
        <div className="section-heading"><span>WHY SMARTPARK</span><h2>Parking without the hassle</h2></div>
        <div className="feature-grid">
          <article><b>01</b><h3>View live slots</h3><p>See real-time availability across every campus parking zone.</p></article>
          <article><b>02</b><h3>Reserve in advance</h3><p>Choose a slot and time that fits your schedule perfectly.</p></article>
          <article><b>03</b><h3>Cancel or release</h3><p>Manage active bookings and free occupied spaces instantly.</p></article>
        </div>
      </section>
      <section className="how" id="how"><div className="section-heading"><span>HOW IT WORKS</span><h2>Three simple steps</h2></div><div className="steps"><div><i>1</i><h3>Create account</h3></div><div><i>2</i><h3>Choose a slot</h3></div><div><i>3</i><h3>Confirm booking</h3></div></div></section>
    </main>
  </>;
}

function AuthPage({ mode }) {
  const [form, setForm] = useState({ name:'', email:'', studentId:'', phone:'', password:'', confirmPassword:'' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();
  const admin = mode === 'admin';
  const register = mode === 'register';
  const update = (e) => setForm({ ...form, [e.target.name]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setError('');
    if (register && form.password !== form.confirmPassword) return setError('Passwords do not match');
    setLoading(true);
    try {
      const endpoint = register ? '/auth/register' : admin ? '/auth/admin-login' : '/auth/login';
      const { data } = await api.post(endpoint, form);
      login(data);
      navigate(data.user.role === 'admin' ? '/admin' : '/dashboard');
    } catch (e) {
      setError(
        e.response?.data?.message
        || (e.code === 'ERR_NETWORK'
          ? 'Cannot reach the server. Please check that the API is running and CORS allows this origin.'
          : e.response?.status
            ? `Request failed (HTTP ${e.response.status}). Check that VITE_API_URL points to your backend /api.`
            : 'Unable to continue')
      );
    }
    finally { setLoading(false); }
  };
  return <div className="auth-page"><NavLink className="auth-logo" to="/"><Logo /></NavLink><div className="auth-card">
    <span className="eyebrow">{admin?'ADMIN PORTAL':register?'CREATE ACCOUNT':'WELCOME BACK'}</span>
    <h1>{admin?'Admin login':register?'Join SmartPark':'Sign in'}</h1>
    {error && <div className="alert error">{error}</div>}
    <form onSubmit={submit}>
      {register && <label>Full name<input name="name" value={form.name} onChange={update} required /></label>}
      <label>Email address<input type="email" name="email" value={form.email} onChange={update} required /></label>
      {register && <><label>Student ID<input name="studentId" value={form.studentId} onChange={update} required /></label><label>Phone number<input name="phone" value={form.phone} onChange={update} required /></label></>}
      <label>Password<input type="password" name="password" value={form.password} onChange={update} required minLength={6} /></label>
      {register && <label>Confirm password<input type="password" name="confirmPassword" value={form.confirmPassword} onChange={update} required /></label>}
      <button className="btn primary wide" disabled={loading}>{loading?'Please wait...':admin?'Login as admin':register?'Create account':'Sign in'}</button>
    </form>
    {!admin && <p className="auth-switch">{register?'Already have an account?':'New to SmartPark?'} <NavLink to={register?'/login':'/register'}>{register?'Sign in':'Create account'}</NavLink></p>}
  </div></div>;
}

function DashboardLayout({ children, admin=false }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const accountType=user?.role==='admin'?'Administrator':'Student account';
  const [collapsed,setCollapsed]=useState(false);
  const [mobileOpen,setMobileOpen]=useState(false);
  const [profileMenuOpen,setProfileMenuOpen]=useState(false);
  const accountMenuRef=useRef(null);
  useEffect(()=>{
    if(!profileMenuOpen)return undefined;
    const closeOnOutsideClick=event=>{if(!accountMenuRef.current?.contains(event.target))setProfileMenuOpen(false)};
    const closeOnEscape=event=>{if(event.key==='Escape')setProfileMenuOpen(false)};
    document.addEventListener('pointerdown',closeOnOutsideClick);
    document.addEventListener('keydown',closeOnEscape);
    return ()=>{document.removeEventListener('pointerdown',closeOnOutsideClick);document.removeEventListener('keydown',closeOnEscape)};
  },[profileMenuOpen]);
  const exit = () => { setProfileMenuOpen(false);logout(); navigate('/'); };
  const closeMobile=()=>setMobileOpen(false);
  const closeProfileMenu=()=>setProfileMenuOpen(false);
  const link=(to,name,label,end=false)=><NavLink key={to} to={to} end={end} className="app-nav-link" title={label} aria-label={label} onClick={closeMobile}><span className="nav-icon"><Icon name={name}/></span><span className="nav-label">{label}</span></NavLink>;
  return <div className={`app-shell${collapsed?' is-collapsed':''}${mobileOpen?' mobile-open':''}`}>
    {mobileOpen&&<button className="sidebar-backdrop" aria-label="Close navigation" onClick={closeMobile}/>}
    <aside className="app-sidebar">
      <div className="sidebar-brand"><Logo/><button className="sidebar-collapse" onClick={()=>setCollapsed(!collapsed)} aria-label={collapsed?'Expand navigation':'Collapse navigation'} title={collapsed?'Expand navigation':'Collapse navigation'}><Icon name="collapse" size={17}/></button></div>
      <div className="sidebar-section-label">{admin?'WORKSPACE':'MENU'}</div>
      <nav className="app-navigation">
        {link(admin?'/admin':'/dashboard','overview','Overview',true)}
        {admin ? <>
          {link('/map','map','Campus Map')}
          {link('/admin/slots','slots','Manage Slots')}
          {link('/admin/ev-slots','car','EV Charging')}
          {link('/admin/users','users','Users')}
          {link('/admin/bookings','bookings','Reservations')}
          {link('/admin/reports','reports','Reports')}
          {link('/admin/pricing','pricing','Pricing & Coupons')}
          {link('/admin/payments','payments','Payments')}
          {link('/admin/scan','scan','Scan QR')}
          {link('/admin/feedback','feedback','Feedback')}
        </> : <>
          {link('/slots','slots','Parking Slots')}
          {link('/map','map','Campus Map')}
          {link('/bookings','bookings','My Bookings')}
          {link('/calendar','calendar','Calendar')}
          {link('/payments','payments','Payments')}
          {link('/passes','pass','Monthly Pass')}
          {link('/notifications','notifications','Notifications')}
          {link('/feedback','feedback','Feedback')}
        </>}
        {link('/profile','profile','Profile')}
      </nav>
      <div className="sidebar-footer">
        <div className="sidebar-user" title={user?.name||'Campus user'}><div className="avatar">{user?.name?.[0]||'U'}</div><div className="sidebar-user-copy"><b>{user?.name||'Campus user'}</b><small>{admin?'Administrator':user?.email||'Student account'}</small></div></div>
        <button className="logout-button" onClick={exit} title="Log out" aria-label="Log out"><Icon name="logout" size={18}/><span className="nav-label">Log out</span></button>
      </div>
    </aside>
    <div className="main-shell">
      <header className="app-header">
        <div className="header-start"><button className="mobile-menu" onClick={()=>setMobileOpen(true)} aria-label="Open navigation"><Icon name="menu" size={21}/></button><div><small>{admin?'ADMIN CONSOLE':'SMART CAMPUS'}</small><h2>{admin?'Campus operations':'Parking workspace'}</h2></div></div>
      <div className="header-account" ref={accountMenuRef}>
        <button type="button" className="header-account-trigger" aria-haspopup="menu" aria-expanded={profileMenuOpen} aria-label={`Account menu for ${user?.name||'Campus user'}`} onClick={()=>setProfileMenuOpen(open=>!open)}>
          <span className="header-account-copy"><b>{user?.name||'Campus user'}</b><small>{accountType}</small></span><span className="avatar">{user?.name?.[0]||'U'}</span><Icon name="chevron" size={15}/>
        </button>
        {profileMenuOpen&&<div className="profile-dropdown" role="menu" aria-label="Account options">
          <div className="profile-dropdown-heading"><b>{user?.name||'Campus user'}</b><small>{accountType}</small></div>
          <NavLink role="menuitem" to="/profile" onClick={closeProfileMenu}><Icon name="profile" size={16}/>My Profile</NavLink>
          <NavLink role="menuitem" to="/profile#account-settings" onClick={closeProfileMenu}><Icon name="settings" size={16}/>Account Settings</NavLink>
          <button type="button" role="menuitem" onClick={exit}><Icon name="logout" size={16}/>Logout</button>
        </div>}
      </div>
      </header>
      <main className="dashboard-main">{children}</main>
    </div>
  </div>;
}

function Stat({ label, value, tone = 'blue', to, icon = 'activity', caption }) {
  const content=<><span className={`stat-icon ${tone}`}><Icon name={icon} size={19}/></span><div><small>{label}</small><b>{value}</b>{caption&&<span className="stat-caption">{caption}</span>}</div><span className="stat-arrow"><Icon name="arrow" size={15}/></span></>;
  return to?<NavLink className="stat-card stat-link" to={to}>{content}</NavLink>:<div className="stat-card">{content}</div>;
}

function AvailabilityCounts({ availability }) {
  if(!availability)return null;
  const counts=[
    ['available','Available',availability.availableSlots],
    ['reserved','Reserved',availability.reservedSlots],
    ['occupied','Occupied',availability.occupiedSlots],
    ['maintenance','Maintenance',availability.maintenanceSlots]
  ];
  return <div className="availability-counts" aria-label="Campus parking status counts">
    {counts.map(([status,label,count])=><span className={`availability-count ${status}`} key={status}><i/><b>{count??0}</b>{label}</span>)}
  </div>;
}

function UserDashboard() {
  const [availability,setAvailability]=useState(null);const [bookings,setBookings]=useState([]);const [payments,setPayments]=useState([]);
  const [error,setError]=useState('');const [loading,setLoading]=useState(true);
  const {user}=useAuth();
  const load=useCallback(()=>Promise.all([api.get('/slots/availability'),api.get('/bookings/my-bookings'),api.get('/payments/mine')])
    .then(([a,b,c])=>{setAvailability(a.data);setBookings(b.data);setPayments(c.data);setError('')})
    .catch(e=>setError(e.response?.data?.message||'Unable to load dashboard data'))
    .finally(()=>setLoading(false)),[]);
  const retry=()=>{setError('');setLoading(true);load()};
  useEffect(()=>{
    load();
    const timer=setInterval(load,10000);
    return()=>clearInterval(timer);
  },[load]);
  const active=bookings.filter(b=>['reserved','occupied'].includes(b.bookingStatus)).length;
  const today=localDateString(new Date());
  const upcoming=bookings.filter(b=>['pending_payment','reserved'].includes(b.bookingStatus)&&b.bookingDate>=today).sort((a,b)=>a.bookingDate.localeCompare(b.bookingDate)||a.startTime.localeCompare(b.startTime)).slice(0,4);
  const spent=payments.filter(payment=>payment.status==='captured').reduce((total,payment)=>total+payment.amount/100,0);
  const recentActivity=[...bookings].sort((a,b)=>new Date(b.updatedAt||b.createdAt)-new Date(a.updatedAt||a.createdAt)).slice(0,5).map(booking=>{
    const payment=payments.find(item=>String(item.bookingId?._id||item.bookingId)===String(booking._id));
    return {...booking,paymentStatus:payment?.status||booking.paymentStatus||'unknown'};
  });
  return <DashboardLayout><section className="welcome-card">
      <div className="welcome-copy"><span className="eyebrow">YOUR CAMPUS PARKING, SIMPLIFIED</span><h1>Good day, {user?.name||'there'}</h1><p>Find a space, reserve it in advance, and get on with your day. Your campus parking is all in one place.</p><NavLink className="btn primary" to="/slots">Reserve a spot <Icon name="arrow" size={17}/></NavLink></div>
      <div className="welcome-illustration" aria-hidden="true"><div className="illustration-sun"/><div className="illustration-building building-one"/><div className="illustration-building building-two"/><div className="illustration-road"><span/><span/><span/></div><div className="illustration-car"><Icon name="car" size={58}/></div><div className="illustration-plant plant-one"/><div className="illustration-plant plant-two"/></div>
    </section>
    {error&&<div className="alert error dashboard-error" role="alert"><span>{error}</span><button type="button" className="btn ghost small" onClick={retry}>Try again</button></div>}
    <div className="stats">
      <Stat label="Total bookings" value={loading||error?'—':bookings.length} caption="Reservations on your account" icon="bookings" to="/bookings"/>
      <Stat label="Active reservations" value={loading||error?'—':active} caption="Reserved or currently in use" icon="car" tone="orange" to="/bookings?status=active"/>
      <Stat label="Available slots" value={loading||error?'—':availability?.availableSlots??0} caption="Ready to reserve across campus" icon="slots" tone="green" to="/slots?status=available"/>
      <Stat label="Total amount spent" value={loading||error?'—':`₹${spent.toFixed(2)}`} caption="Payments confirmed by the backend" icon="payments" tone="purple" to="/payments"/>
    </div>
    {!error&&<AvailabilityCounts availability={availability}/>}
    <div className="dashboard-panels">
      <section className="panel upcoming-panel"><div className="panel-head"><div><span className="panel-kicker">PLAN AHEAD</span><h3>Upcoming reservations</h3></div><NavLink to="/bookings">View all <Icon name="arrow" size={14}/></NavLink></div>
        {loading?<div className="empty">Loading your reservations…</div>:error?<div className="dashboard-empty compact-empty"><b>Reservations aren’t available right now</b><p>Try loading your dashboard again.</p><button type="button" className="btn ghost small" onClick={retry}>Try again</button></div>:upcoming.length?<div className="upcoming-list">{upcoming.map(booking=><article className="upcoming-item" key={booking._id}>
          <span className="upcoming-slot"><Icon name="car" size={19}/><b>{booking.parkingSlotId?.slotNumber||'—'}</b></span>
          <div className="upcoming-copy"><b>{booking.bookingDate} · {booking.startTime}–{booking.endTime}</b><small>{booking.vehicleNumber} · {booking.vehicleType}</small></div>
          <div className="upcoming-actions"><span className={`activity-badge ${booking.bookingStatus}`}>{booking.bookingStatus.replaceAll('_',' ')}</span><NavLink className="upcoming-details" aria-label={`Reservation details for ${booking.bookingId}`} to={`/bookings/${booking._id}/invoice`}>Details</NavLink></div>
        </article>)}</div>:<div className="dashboard-empty"><span className="empty-visual calendar-visual"><Icon name="calendar" size={26}/><span><Icon name="car" size={14}/></span></span><b>No upcoming reservations</b><p>Choose your zone and parking time. Your reservation details will appear here.</p><NavLink className="btn primary small" to="/slots">Reserve Your First Spot <Icon name="arrow" size={14}/></NavLink></div>}
      </section>
      <section className="panel activity-panel"><div className="panel-head"><div><span className="panel-kicker">LATEST UPDATES</span><h3>Recent activity</h3></div><NavLink to="/bookings">View all <Icon name="arrow" size={14}/></NavLink></div>
        {loading?<div className="empty">Loading activity…</div>:error?<div className="empty">Activity could not be loaded.</div>:recentActivity.length?<div className="activity-list">{recentActivity.map(booking=><article className="activity-item" key={booking._id}>
          <span className="activity-icon"><Icon name="bookings" size={16}/></span><div className="activity-copy"><b>{booking.bookingId}</b><small>Slot {booking.parkingSlotId?.slotNumber||'—'} · {booking.parkingSlotId?.location||'Campus parking'}</small><time>{booking.bookingDate} · {booking.startTime}–{booking.endTime}</time></div>
          <div className="activity-badges"><span className={`activity-badge payment-${booking.paymentStatus}`}>Payment · {booking.paymentStatus.replaceAll('_',' ')}</span><span className={`activity-badge ${booking.bookingStatus}`}>Reservation · {booking.bookingStatus.replaceAll('_',' ')}</span></div>
        </article>)}</div>:<div className="dashboard-empty compact-empty"><b>No recent reservations</b><p>Your bookings and payment updates will appear here.</p><NavLink className="btn ghost small" to="/slots">Explore parking</NavLink></div>}
      </section>
    </div>
    <section className="panel recent-bookings"><div className="panel-head"><div><span className="panel-kicker">YOUR HISTORY</span><h3>Recent bookings</h3></div><NavLink to="/bookings">View all <Icon name="arrow" size={14}/></NavLink></div>
      {loading?<div className="empty">Loading bookings…</div>:error?<div className="empty">Bookings could not be loaded.</div>:<BookingTable bookings={bookings.slice(0,5)} compact refresh={load}/>}
    </section>
  </DashboardLayout>;
}

function SlotsPage() {
  const [slots,setSlots]=useState([]); const [selected,setSelected]=useState(null);
  const [availability,setAvailability]=useState(null);
  const [loading,setLoading]=useState(true);const [error,setError]=useState('');
  const [searchParams]=useSearchParams();
  const requestedStatus=searchParams.get('status');
  const [filters,setFilters]=useState({search:'',location:'all',vehicleType:'all',status:['available','reserved','occupied','maintenance'].includes(requestedStatus)?requestedStatus:'all'});
  const load=useCallback(()=>api.get('/slots/availability',{params:{includeSlots:true}}).then(({data})=>{setAvailability(data);setSlots(data.slots);setError('')}).catch(e=>setError(e.response?.data?.message||'Unable to load parking slots')).finally(()=>setLoading(false)),[]);
  useEffect(()=>{load();const timer=setInterval(load,10000);return()=>clearInterval(timer)},[load]);
  const locations=[...new Set(slots.map(slot=>slot.location))].sort();
  const visibleSlots=slots.filter(slot=>
    `${slot.slotNumber} ${slot.location}`.toLowerCase().includes(filters.search.toLowerCase()) &&
    (filters.location==='all'||slot.location===filters.location) &&
    (filters.vehicleType==='all'||slot.vehicleType===filters.vehicleType) &&
    (filters.status==='all'||slot.status===filters.status)
  );
  return <DashboardLayout><div className="page-title"><div><span>PARKING MAP</span><h1>Choose a parking slot</h1></div></div>
    {error&&<div className="alert error">{error}</div>}
    {!error&&<AvailabilityCounts availability={availability}/>}
    <div className="legend"><b><i className="green"/>Available</b><b><i className="orange"/>Reserved</b><b><i className="red"/>Occupied</b><b><i className="grey"/>Maintenance</b></div>
    <div className="slot-filters"><input aria-label="Search slots" placeholder="Search slot or location" value={filters.search} onChange={e=>setFilters({...filters,search:e.target.value})}/><select aria-label="Filter by location" value={filters.location} onChange={e=>setFilters({...filters,location:e.target.value})}><option value="all">All locations</option>{locations.map(location=><option key={location}>{location}</option>)}</select><select aria-label="Filter by vehicle type" value={filters.vehicleType} onChange={e=>setFilters({...filters,vehicleType:e.target.value})}><option value="all">All vehicles</option><option>Car</option><option>Bike</option><option>SUV</option><option>Electric Vehicle</option><option>Truck</option><option>Bus</option><option>Auto</option><option>Any</option></select><select aria-label="Filter by slot status" value={filters.status} onChange={e=>setFilters({...filters,status:e.target.value})}><option value="all">All statuses</option><option value="available">Available</option><option value="reserved">Reserved</option><option value="occupied">Occupied</option><option value="maintenance">Maintenance</option></select></div>
    {loading?<div className="panel empty">Loading parking slots...</div>:<section className="slot-grid">{visibleSlots.map(slot=><button key={slot._id} disabled={['occupied','maintenance'].includes(slot.status)} onClick={()=>setSelected(slot)} className={`slot-card ${slot.status}${selected?._id===slot._id?' selected':''}`}><span className="slot-status">{slot.status}</span><strong>{slot.slotNumber}</strong><small>{slot.location}{getCampusZone(slot)&&getCampusZone(slot)!==slot.location?` · ${getCampusZone(slot)}`:''} · {slot.vehicleType}{slot.evChargingAvailable?' · EV charging':''}</small></button>)}</section>}
    {!loading&&!visibleSlots.length&&<div className="empty panel">{slots.length?'No slots match these filters.':'No parking slots are available yet.'}</div>}
    {selected&&<ReservationModal slot={selected} close={()=>setSelected(null)} />}
  </DashboardLayout>;
}

function CampusMapPage() {
  const { user }=useAuth();
  const [availability,setAvailability]=useState(null);
  const [bookings,setBookings]=useState([]);
  const [pricing,setPricing]=useState(null);
  const [selectedSlotId,setSelectedSlotId]=useState('');
  const [reserveSlot,setReserveSlot]=useState(null);
  const [search,setSearch]=useState('');
  const [zoneFilter,setZoneFilter]=useState('all');
  const [error,setError]=useState('');
  const [bookingActionError,setBookingActionError]=useState('');
  const [cancellingBookingId,setCancellingBookingId]=useState('');
  const [pricingError,setPricingError]=useState('');
  const [loading,setLoading]=useState(true);
  const load=useCallback(()=>Promise.all([
    api.get('/slots/availability',{params:{includeSlots:true}}),
    api.get('/bookings/active')
  ]).then(([slotData,bookingData])=>{
    setAvailability(slotData.data);
    setBookings(bookingData.data);
    setError('');
  }).catch(e=>setError(e.response?.data?.message||'Unable to load campus map'))
    .finally(()=>setLoading(false)),[]);
  useEffect(()=>{
    load();
    const timer=setInterval(load,10000);
    return()=>clearInterval(timer);
  },[load]);
  useEffect(()=>{
    let active=true;
    api.get('/pricing')
      .then(({data})=>{if(active)setPricing(data)})
      .catch(e=>{if(active)setPricingError(e.response?.data?.message||'Unable to load parking prices')});
    return()=>{active=false};
  },[]);

  const zones=availability?.zones||[];
  const selectedSlot=availability?.slots?.find(slot=>slot._id===selectedSlotId)||null;
  const searchTerm=search.trim().toLowerCase();
  const unassignedZone=zones.find(zone=>zone.name==='Unassigned Zone');
  const unassignedSlots=(unassignedZone?.slots||[]).filter(slot=>!searchTerm||`${slot.slotNumber} ${slot.location} ${slot.status} ${slot.vehicleType}`.toLowerCase().includes(searchTerm));
  const visibleZones=zones.filter(zone=>
    zone.name!=='Unassigned Zone' &&
    (zoneFilter==='all'||zone.name===zoneFilter) &&
    (!searchTerm||zone.slots.some(slot=>`${slot.slotNumber} ${slot.location} ${slot.status} ${slot.vehicleType}`.toLowerCase().includes(searchTerm)))
  );
  const selectedBookings=selectedSlot?bookings
    .filter(booking=>
      String(booking.parkingSlotId?._id||booking.parkingSlotId)===String(selectedSlot._id) &&
      ['pending_payment','reserved','occupied'].includes(booking.bookingStatus)
    )
    .sort((a,b)=>a.bookingDate.localeCompare(b.bookingDate)||a.startTime.localeCompare(b.startTime)):[] ;
  const hourlyRates=Object.entries(pricing?.hourlyRates||{}).filter(([,rate])=>Number.isFinite(Number(rate)));
  const startingRate=hourlyRates.length?Math.min(...hourlyRates.map(([,rate])=>Number(rate))):null;
  const oneHourEstimate=selectedSlot?.vehicleType==='Any'?startingRate:Number(pricing?.hourlyRates?.[selectedSlot?.vehicleType]);
  const canCancelMapBooking=booking=>{
    if(!['pending_payment','reserved'].includes(booking.bookingStatus))return false;
    if(user?.role==='admin')return true;
    const now=new Date();
    const today=localDateString(now);
    return booking.bookingDate>today||(booking.bookingDate===today&&localTimeString(now)<booking.startTime);
  };
  const cancelMapBooking=async booking=>{
    if(!window.confirm(`Cancel booking ${booking.bookingId}?`))return;
    setCancellingBookingId(booking._id);
    setBookingActionError('');
    try{
      await api.put(`/bookings/${booking._id}/cancel`);
      await load();
    }catch(e){setBookingActionError(e.response?.data?.message||'Unable to cancel booking')}
    finally{setCancellingBookingId('')}
  };

  return <DashboardLayout admin={user?.role==='admin'}>
    <div className="page-title map-page-title"><div><span>CAMPUS GUIDE</span><h1>Parking map</h1></div><NavLink className="btn ghost" to="/slots">View slot list <Icon name="arrow" size={15}/></NavLink></div>
    {error&&<div className="alert error" role="alert">{error}</div>}
    <section className="map-overview" aria-label="Campus parking availability">
      <div><small>AVAILABLE CAMPUS-WIDE</small><b>{loading&&!availability?'—':availability?.availableSlots??0}</b><span>of {availability?.totalSlots??0} parking spaces</span></div>
      <div className="map-overview-status"><span><i className="reserved"/>Reserved <b>{availability?.reservedSlots??0}</b></span><span><i className="occupied"/>Occupied <b>{availability?.occupiedSlots??0}</b></span><span><i className="maintenance"/>Maintenance <b>{availability?.maintenanceSlots??0}</b></span></div>
    </section>
    <section className="map-controls" aria-label="Search and filter parking spaces">
      <label>Search slots or locations<input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="e.g. A12 or Main Library"/></label>
      <label>Filter by zone<select value={zoneFilter} onChange={event=>setZoneFilter(event.target.value)}><option value="all">All zones</option>{zones.filter(zone=>zone.name!=='Unassigned Zone'||zone.totalSlots>0).map(zone=><option key={zone.name} value={zone.name}>{zone.name}</option>)}</select></label>
      <div className="map-legend" aria-label="Parking status legend"><span><i className="available"/>Available</span><span><i className="reserved"/>Reserved</span><span><i className="occupied"/>Occupied</span><span><i className="maintenance"/>Maintenance</span><span><i className="selected"/>Selected</span></div>
    </section>
    {loading&&!availability?<div className="panel map-loading">Loading campus parking...</div>:!availability?<div className="panel map-loading">Campus parking availability could not be loaded.</div>:<div className="map-view-grid">
      <section className="campus-map-board" aria-label="Interactive campus parking layout">
        <div className="map-road horizontal" aria-hidden="true"><span>Campus drive</span></div>
        <div className="map-road vertical" aria-hidden="true"><span>Parking lane</span></div>
        <span className="map-gate entry"><Icon name="arrow" size={13}/> Entry</span>
        <span className="map-gate exit">Exit <Icon name="arrow" size={13}/></span>
        <div className="map-zone-grid">
          {visibleZones.map(zone=>{
            const zoneSlots=zone.slots.filter(slot=>!searchTerm||`${slot.slotNumber} ${slot.location} ${slot.status} ${slot.vehicleType}`.toLowerCase().includes(searchTerm));
            const locations=[...new Set(zoneSlots.map(slot=>slot.location).filter(Boolean))];
            const zoneClass=zone.name.toLowerCase().replace(/\s+/g,'-');
            return <section className={`map-zone ${zoneClass}`} key={zone.name}>
              <div className="map-zone-heading"><span className="map-pin"><Icon name="map" size={16}/></span><div><small>CAMPUS PARKING</small><h2>{zone.name}</h2></div><b>{zone.availableSlots} available</b></div>
              {locations.length>0&&<div className="map-building-labels">{locations.map(location=><span key={location}>{location}</span>)}</div>}
              {zoneSlots.length?<div className="map-slot-grid">{zoneSlots.map(slot=><button key={slot._id} type="button" aria-pressed={selectedSlotId===slot._id} className={`map-slot ${slot.status}${selectedSlotId===slot._id?' selected':''}`} onClick={()=>setSelectedSlotId(slot._id)} title={`${slot.slotNumber} · ${zone.name} · ${slot.location} · ${slot.status}`}><b>{slot.slotNumber}</b><small>{slot.status}</small></button>)}</div>:<div className="map-zone-empty">{searchTerm?'No matching spaces in this zone.':'No slots assigned to this zone yet.'}</div>}
            </section>;
          })}
          {visibleZones.length===0&&<div className="map-empty">{zoneFilter==='Unassigned Zone'||unassignedSlots.length?'Matching unassigned spaces are listed below.':'No slots match your search or zone filter.'}</div>}
        </div>
      </section>
      <aside className="panel map-details" aria-live="polite">
        {selectedSlot?<>
          <div className="map-details-heading"><div><span className="panel-kicker">SPACE DETAILS</span><h2>Slot {selectedSlot.slotNumber}</h2></div><button type="button" className="map-details-close" onClick={()=>setSelectedSlotId('')} aria-label="Close slot details">×</button></div>
          <div className="map-detail-row"><span>Zone</span><b>{getCampusZone(selectedSlot)||'Unassigned Zone'}</b></div>
          <div className="map-detail-row"><span>Location</span><b>{selectedSlot.location}</b></div>
          <div className="map-detail-row"><span>Status</span><b className={`map-status-badge ${selectedSlot.status}`}>{selectedSlot.status}</b></div>
          <div className="map-detail-row"><span>Vehicle type</span><b>{selectedSlot.vehicleType}</b></div>
          <div className="map-detail-row"><span>Parking price</span><b>{selectedSlot.vehicleType==='Any'?startingRate===null?'Vehicle-specific rates':`From ₹${startingRate.toFixed(2)} / hour`:pricing?.hourlyRates?.[selectedSlot.vehicleType]!==undefined?`₹${Number(pricing.hourlyRates[selectedSlot.vehicleType]).toFixed(2)} / hour`:'Price shown when reserving'}</b></div>
          <div className="map-detail-row"><span>Estimated cost · 1 hour</span><b>{Number.isFinite(oneHourEstimate)?`₹${oneHourEstimate.toFixed(2)}`:'Choose vehicle and duration'}</b></div>
          <small className="map-estimate-note">Final cost is calculated from your selected time, vehicle, pass and any coupon.</small>
          {selectedSlot.evChargingAvailable&&<div className="map-detail-row"><span>EV charging</span><b>{pricing?.evChargingRatePerHour!==undefined?`₹${Number(pricing.evChargingRatePerHour).toFixed(2)} / hour`:'Available'}</b></div>}
          {selectedBookings.length?<div className="map-booking-details"><h3>Reservation details</h3>{selectedBookings.slice(0,3).map(booking=><div className="map-booking-card" key={booking._id}>
            <b>{booking.bookingId} · {booking.bookingStatus.replaceAll('_',' ')}</b><span>{booking.bookingDate} · {booking.startTime}–{booking.endTime}</span><span>{booking.vehicleType} · {booking.vehicleNumber}</span>{user?.role==='admin'&&booking.userId?.name&&<small>Booked by {booking.userId.name}</small>}
            {canCancelMapBooking(booking)&&<button type="button" className="map-cancel-button" disabled={cancellingBookingId===booking._id} onClick={()=>cancelMapBooking(booking)}>{cancellingBookingId===booking._id?'Cancelling…':'Cancel booking'}</button>}
          </div>)}</div>:selectedSlot.status!=='available'&&<p className="map-private-note">This space is not available. Reservation details are shown only to the booking owner and campus staff.</p>}
          {bookingActionError&&<div className="alert error" role="alert">{bookingActionError}</div>}
          <button type="button" className="btn primary map-reserve-button" disabled={selectedSlot.status!=='available'} onClick={()=>selectedSlot.status==='available'&&setReserveSlot(selectedSlot)}>{selectedSlot.status==='available'?'Reserve This Slot':'Unavailable'}</button>
          {pricingError&&<small className="map-pricing-error">{pricingError}</small>}
        </>:<div className="map-details-empty"><span className="empty-visual"><Icon name="slots" size={23}/></span><b>Select a parking space</b><p>Choose any numbered slot to view its zone, price, status and reservation details.</p></div>}
      </aside>
    </div>}
    {unassignedZone?.totalSlots>0&&(zoneFilter==='all'||zoneFilter==='Unassigned Zone')&&<section className="panel map-unassigned-note"><div className="map-unassigned-heading"><div><span className="panel-kicker">ZONE ASSIGNMENT</span><h2>Unassigned parking spaces</h2><p>These real slots do not have a campus zone set yet. Assign their verified zone in Manage Slots; they are still included in campus-wide availability.</p></div><b>{unassignedZone.totalSlots} spaces · {unassignedZone.availableSlots} available</b>{user?.role==='admin'&&<NavLink className="btn ghost small" to="/admin/slots">Manage zone assignments</NavLink>}</div>
      {unassignedSlots.length?<div className="map-slot-grid unassigned-slot-grid">{unassignedSlots.map(slot=><button key={slot._id} type="button" aria-pressed={selectedSlotId===slot._id} className={`map-slot ${slot.status}${selectedSlotId===slot._id?' selected':''}`} onClick={()=>setSelectedSlotId(slot._id)} title={`${slot.slotNumber} · ${slot.location} · ${slot.status}`}><b>{slot.slotNumber}</b><small>{slot.location}</small><small>{slot.status}</small></button>)}</div>:<p className="map-unassigned-empty">No unassigned slots match your search.</p>}
    </section>}
    <p className="map-note">Schematic zone layout; listed locations use saved slot records. Availability is shared with the dashboard and refreshes automatically. Reservations remain subject to a final server-side availability check.</p>
    {reserveSlot&&<ReservationModal slot={reserveSlot} close={()=>setReserveSlot(null)}/>}
  </DashboardLayout>;
}

function ReservationModal({ slot, close }) {
  const navigate=useNavigate();
  const today=localDateString(new Date());
  const latestBookingDay=new Date();
  latestBookingDay.setDate(latestBookingDay.getDate()+7);
  const maxBookingDate=localDateString(latestBookingDay);
  const [form,setForm]=useState(()=>({...getReservationDefaults(),vehicleType:slot.vehicleType==='Any'?'Car':slot.vehicleType,evChargingHours:0,couponCode:''}));
  const [error,setError]=useState(''); const [saving,setSaving]=useState(false);
  const [createdBooking,setCreatedBooking]=useState(null);
  const [availability,setAvailability]=useState([]);
  const [availabilityError,setAvailabilityError]=useState('');
  const [availabilityLoading,setAvailabilityLoading]=useState(true);
  const [quote,setQuote]=useState(null);const [quoteError,setQuoteError]=useState('');
  const update=e=>{
    const {name,value}=e.target;
    if(name==='bookingDate'&&value===today){
      const defaults=getReservationDefaults();
      setForm(current=>({...current,...defaults,vehicleNumber:current.vehicleNumber,vehicleType:current.vehicleType,evChargingHours:current.evChargingHours,couponCode:current.couponCode}));
      return;
    }
    setForm(current=>({...current,[name]:name==='evChargingHours'?Number(value):value}));
  };
  useEffect(()=>{
    let active=true;
    const timer=setTimeout(()=>{
      api.post('/bookings/estimate',{...form,slotId:slot._id})
        .then(({data})=>{if(active){setQuote(data);setQuoteError('')}})
        .catch(e=>{if(active){setQuote(null);setQuoteError(e.response?.data?.message||'Unable to estimate parking cost')}})
    },250);
    return ()=>{active=false;clearTimeout(timer)};
  },[form,slot._id]);
  useEffect(()=>{
    let active=true;
    setAvailabilityError('');
    setAvailabilityLoading(true);
    api.get(`/slots/${slot._id}/availability`,{params:{date:form.bookingDate}})
      .then(({data})=>{if(active)setAvailability(data)})
      .catch(e=>{if(active)setAvailabilityError(e.response?.data?.message||'Unable to check existing reservations')})
      .finally(()=>{if(active)setAvailabilityLoading(false)});
    return ()=>{active=false};
  },[slot._id,form.bookingDate]);
  const hasOverlap=form.startTime<form.endTime&&availability.some(item=>form.startTime<item.endTime&&form.endTime>item.startTime);
  const submit=async e=>{e.preventDefault();if(hasOverlap)return;setSaving(true);setError('');
    try{const {data}=await api.post('/bookings',{...form,parkingSlotId:slot._id});if(data.paymentDueAmount>0)setCreatedBooking(data);else{close();navigate('/bookings')}}catch(e){setError(e.response?.data?.message||'Unable to reserve slot')}finally{setSaving(false)}
  };
  const cancelCreatedBooking=async()=>{
    if(!window.confirm('Cancel this reservation?'))return;
    setSaving(true);setError('');
    try{await api.put(`/bookings/${createdBooking._id}/cancel`);close();navigate('/bookings')}
    catch(e){setError(e.response?.data?.message||'Unable to cancel booking')}
    finally{setSaving(false)}
  };
  const returnToBookings=()=>{close();navigate('/bookings')};
  return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&close()}><form className="modal" onSubmit={submit}><button type="button" className="modal-close" onClick={close}>×</button><span className="eyebrow">NEW RESERVATION</span><h2>Reserve slot {slot.slotNumber}</h2><p className="muted">{slot.location} · {slot.vehicleType}</p>{error&&<div className="alert error">{error}</div>}
    {createdBooking?<><div className="alert">Booking {createdBooking.bookingId} is created. Pay within 10 minutes to confirm it.</div><PayButton orderPath={`/payments/bookings/${createdBooking._id}/order`} onPaid={returnToBookings}/><button type="button" className="btn ghost wide" onClick={returnToBookings}>Pay later</button><button type="button" className="table-btn danger" onClick={cancelCreatedBooking} disabled={saving}>{saving?'Cancelling...':'Cancel booking'}</button></>:<>
    <div className="form-grid"><label>Booking date<input type="date" name="bookingDate" min={today} max={maxBookingDate} value={form.bookingDate} onChange={update} required /></label><label>Vehicle type<select name="vehicleType" value={form.vehicleType} disabled={slot.vehicleType!=='Any'} onChange={update}><option>Bike</option><option>Car</option><option>SUV</option><option>Electric Vehicle</option><option>Truck</option><option>Bus</option><option>Auto</option></select></label><label>Vehicle number<input name="vehicleNumber" value={form.vehicleNumber} onChange={update} required placeholder="KA 01 AB 1234"/></label><label>Entry time<input type="time" name="startTime" value={form.startTime} onChange={update} required /></label><label>Expected exit<input type="time" name="endTime" value={form.endTime} onChange={update} required /></label>{slot.evChargingAvailable&&form.vehicleType==='Electric Vehicle'&&<label>EV charging duration (hours)<input type="number" min="0" max={quote?.durationHours||24} step="0.25" name="evChargingHours" value={form.evChargingHours} onChange={update}/></label>}<label>Promotional coupon<input name="couponCode" value={form.couponCode} onChange={update} placeholder="Optional code"/></label></div>
    {availabilityError&&<div className="alert error">{availabilityError}</div>}
    {availability.length>0&&<div className="availability-list"><b>Already reserved for this date</b><div>{availability.map(item=><span key={`${item.startTime}-${item.endTime}`}>{item.startTime}–{item.endTime} · {item.bookingStatus}</span>)}</div></div>}
    {hasOverlap&&<div className="alert error">This time overlaps an existing reservation.</div>}
    {quoteError&&<div className="alert error">{quoteError}</div>}
    {quote&&<div className="price-breakdown"><b>Estimated cost · {quote.durationHours} hours</b><span>Parking ({quote.hourlyRate}/hour)<b>₹{quote.grossParkingFee.toFixed(2)}</b></span>{quote.monthlyPassDiscount>0&&<span>Monthly pass discount<b>−₹{quote.monthlyPassDiscount.toFixed(2)}</b></span>}{quote.chargingFee>0&&<span>EV charging ({quote.chargingHours} hours)<b>₹{quote.chargingFee.toFixed(2)}</b></span>}{quote.discount>0&&<span>Coupon {quote.couponCode}<b>−₹{quote.discount.toFixed(2)}</b></span>}<strong>Total due<b>₹{quote.total.toFixed(2)}</b></strong>{quote.hasMonthlyPass&&<small>Active monthly pass covers parking; EV charging is billed separately.</small>}</div>}
    <button className="btn primary wide" disabled={saving||availabilityLoading||hasOverlap||Boolean(availabilityError)||!quote}>{saving?'Creating booking...':availabilityLoading?'Checking availability...':quote?'Create booking':'Calculating cost...'}</button>
    </>}
  </form></div>;
}

function BookingTable({ bookings, compact=false, refresh, showReceipt=false }) {
  const [actionError,setActionError]=useState('');
  const action=async(id,kind)=>{
    if(kind!=='check-in'&&!window.confirm(kind==='cancel'?'Cancel this reservation?':'Release this parking slot?'))return;
    setActionError('');
    try{await api.put(`/bookings/${id}/${kind}`);refresh?.()}
    catch(e){setActionError(e.response?.data?.message||'Unable to update this booking')}
  };
  if(!bookings.length)return <div className="empty">No bookings found.</div>;
  const now=new Date();
  const today=localDateString(now);
  const time=localTimeString(now);
  return (
    <div className="table-wrap">
      {actionError && <div className="alert error">{actionError}</div>}
      <table>
        <thead>
          <tr>
            <th>Booking</th><th>Slot</th><th>Location</th><th>Date & time</th><th>Vehicle</th><th>Cost</th><th>Status</th>
            {!compact && <th>Action</th>}
          </tr>
        </thead>
        <tbody>
          {bookings.map((b) => (
            <tr key={b._id}>
              <td><b>{b.bookingId}</b></td>
              <td>{b.parkingSlotId?.slotNumber || '-'}</td>
              <td>{b.parkingSlotId?.location || '-'}{getCampusZone(b.parkingSlotId||{})&&getCampusZone(b.parkingSlotId)!==b.parkingSlotId?.location&&<small className="table-subline">{getCampusZone(b.parkingSlotId)}</small>}</td>
              <td>{b.bookingDate}<br/><small>{b.startTime} - {b.endTime} · {getDurationLabel(b)}</small></td>
              <td>{b.vehicleNumber}<br/><small>{b.vehicleType}</small></td>
              <td>₹{Number(b.priceBreakdown?.total||0).toFixed(2)}{b.paymentDueAmount>0&&<small className="due-label">₹{Number(b.paymentDueAmount).toFixed(2)} due</small>}</td>
              <td><span className={`badge ${b.bookingStatus}`}>{b.bookingStatus}</span></td>
              {!compact && (
                <td>
                  <div className="booking-actions">
                    {showReceipt&&<NavLink className="table-btn receipt-link" to={`/bookings/${b._id}/invoice`}>Receipt</NavLink>}
                    {(b.bookingStatus==='pending_payment'||b.paymentDueAmount>0)&&<PayButton orderPath={`/payments/bookings/${b._id}/order`} onPaid={refresh}/>}
                    {b.bookingStatus==='reserved'&&b.bookingDate===today&&time>=b.startTime&&time<=b.endTime&&<button className="table-btn check-in" onClick={()=>action(b._id,'check-in')}>Check in</button>}
                    {b.bookingStatus==='occupied'&&<button className="table-btn" onClick={()=>action(b._id,'release')}>Release</button>}
                    {(b.bookingStatus==='pending_payment'||(b.bookingStatus==='reserved'&&(b.bookingDate>today||(b.bookingDate===today&&time<b.startTime))))&&<button className="table-btn danger" onClick={()=>action(b._id,'cancel')}>Cancel booking</button>}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BookingsPage() {
  const [searchParams]=useSearchParams();
  const [bookings,setBookings]=useState([]);
  const [availability,setAvailability]=useState(null);
  const [loading,setLoading]=useState(true);const [error,setError]=useState('');
  const [statusFilter,setStatusFilter]=useState(searchParams.get('status')==='active'?'active':'all');
  const load=useCallback(()=>Promise.all([api.get('/bookings/my-bookings'),api.get('/slots/availability')])
    .then(([bookingResponse,availabilityResponse])=>{setBookings(bookingResponse.data);setAvailability(availabilityResponse.data);setError('')})
    .catch(e=>setError(e.response?.data?.message||'Unable to load bookings'))
    .finally(()=>setLoading(false)),[]);
  useEffect(()=>{load();const timer=setInterval(load,10000);return()=>clearInterval(timer)},[load]);
  const visibleBookings=statusFilter==='active'?bookings.filter(b=>['reserved','occupied'].includes(b.bookingStatus)):
    statusFilter==='upcoming'?bookings.filter(b=>['pending_payment','reserved'].includes(b.bookingStatus)&&b.bookingDate>=localDateString(new Date())):
    statusFilter==='all'?bookings:bookings.filter(b=>b.bookingStatus===statusFilter);
  return <DashboardLayout><div className="page-title booking-page-title"><div><span>MY ACTIVITY</span><h1>{statusFilter==='active'?'Active bookings':'My bookings'}</h1></div><label className="booking-filter">Filter bookings<select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="all">All bookings</option><option value="upcoming">Upcoming</option><option value="active">Active</option><option value="pending_payment">Payment pending</option><option value="reserved">Reserved</option><option value="occupied">Occupied</option><option value="completed">Completed</option><option value="expired">Expired</option><option value="cancelled">Cancelled</option></select></label></div>
    {error&&<div className="alert error">{error}</div>}
    {!error&&<AvailabilityCounts availability={availability}/>}
    <section className="panel">{loading?<div className="empty">Loading your bookings…</div>:visibleBookings.length?<BookingTable bookings={visibleBookings} refresh={load} showReceipt/>:<div className="dashboard-empty"><span className="empty-visual"><Icon name="bookings" size={24}/></span><b>No bookings found</b><p>Try a different filter or reserve a parking slot.</p><NavLink className="btn primary small" to="/slots">Reserve now</NavLink></div>}</section>
  </DashboardLayout>;
}

function BookingCalendar() {
  const [bookings,setBookings]=useState([]);
  const [month,setMonth]=useState(()=>{const date=new Date();return new Date(date.getFullYear(),date.getMonth(),1)});
  const [selectedDate,setSelectedDate]=useState(localDateString(new Date()));
  const [error,setError]=useState('');
  const load=()=>api.get('/bookings/my-bookings').then(r=>{setBookings(r.data);setError('')}).catch(e=>setError(e.response?.data?.message||'Unable to load bookings'));
  useEffect(()=>{load()},[]);
  const offset=(month.getDay()+6)%7;
  const daysInMonth=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();
  const cells=[...Array(offset).fill(null),...Array.from({length:daysInMonth},(_,i)=>i+1)];
  while(cells.length%7)cells.push(null);
  const counts=bookings.reduce((result,booking)=>{result[booking.bookingDate]=(result[booking.bookingDate]||0)+1;return result},{});
  const selectedBookings=bookings.filter(booking=>booking.bookingDate===selectedDate);
  const moveMonth=(amount)=>{const next=new Date(month.getFullYear(),month.getMonth()+amount,1);setMonth(next);setSelectedDate(localDateString(next))};
  const dateLabel=new Intl.DateTimeFormat(undefined,{month:'long',year:'numeric'}).format(month);
  return <DashboardLayout><div className="page-title"><div><span>MY ACTIVITY</span><h1>Booking calendar</h1></div><NavLink className="btn ghost" to="/bookings">List view</NavLink></div>
    {error&&<div className="alert error">{error}</div>}
    <section className="calendar-layout"><div className="panel calendar-panel"><div className="calendar-head"><button className="table-btn" onClick={()=>moveMonth(-1)} aria-label="Previous month">‹</button><h2>{dateLabel}</h2><button className="table-btn" onClick={()=>moveMonth(1)} aria-label="Next month">›</button></div><div className="calendar-grid">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day=><b className="weekday" key={day}>{day}</b>)}{cells.map((day,index)=>{if(!day)return <span className="calendar-empty" key={`empty-${index}`}/>;const date=new Date(month.getFullYear(),month.getMonth(),day);const dateKey=localDateString(date);return <button key={dateKey} className={`calendar-day ${selectedDate===dateKey?'selected':''} ${counts[dateKey]?'has-bookings':''}`} onClick={()=>setSelectedDate(dateKey)}><span>{day}</span>{counts[dateKey]>0&&<i>{counts[dateKey]}</i>}</button>})}</div><div className="calendar-legend"><span><i/>Number indicates bookings for that day</span></div></div>
      <div className="panel calendar-detail"><span className="eyebrow">SELECTED DAY</span><h2>{new Date(`${selectedDate}T12:00:00`).toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'})}</h2><BookingTable bookings={selectedBookings} refresh={load} showReceipt/></div>
    </section>
  </DashboardLayout>;
}

function ProfilePage() {
  const { user,login,logout }=useAuth(); const navigate=useNavigate(); const [form,setForm]=useState({name:user?.name||'',studentId:user?.studentId||'',phone:user?.phone||'',password:''}); const [message,setMessage]=useState('');
  const submit=async e=>{e.preventDefault();try{const {data}=await api.put('/auth/profile',form);setMessage('Profile updated successfully');setForm({...form,password:''});const token=localStorage.getItem('smartpark_token');login({token,user:data.user})}catch(e){setMessage(e.response?.data?.message||'Unable to update profile')}};
  const signOut=()=>{logout();navigate('/')};
  return <DashboardLayout admin={user?.role==='admin'}><div className="page-title" id="my-profile"><div><span>ACCOUNT</span><h1>Profile settings</h1></div></div><section className="panel profile-panel" id="account-settings"><div className="profile-avatar">{user?.name?.[0]}</div><form onSubmit={submit}>{message&&<div className="alert">{message}</div>}<div className="form-grid"><label>Full name<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label><label>Email<input value={user?.email||''} disabled/></label>{user?.role==='user'&&<label>Student ID<input value={form.studentId} onChange={e=>setForm({...form,studentId:e.target.value})}/></label>}<label>Phone number<input value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></label><label>New password<input type="password" value={form.password} onChange={e=>setForm({...form,password:e.target.value})} placeholder="Leave blank to keep current"/></label></div><div className="profile-actions"><button className="btn primary">Save changes</button><button type="button" className="btn ghost profile-logout" onClick={signOut}>Log out</button></div></form></section></DashboardLayout>;
}

function ReservationQr({ booking }) {
  const [qr,setQr]=useState(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    if(booking.bookingStatus!=='reserved'||booking.paymentStatus!=='paid')return undefined;
    api.get(`/bookings/${booking._id}/qr`).then(({data})=>{if(active)setQr(data.qrCode)})
      .catch(e=>{if(active)setError(e.response?.data?.message||'Unable to generate reservation QR')});
    return ()=>{active=false};
  },[booking._id,booking.bookingStatus,booking.paymentStatus]);
  if(booking.bookingStatus!=='reserved'||booking.paymentStatus!=='paid')return null;
  return <section className="receipt-section qr-section"><h2>Check-in QR code</h2>{qr?<img src={qr} alt={`Check-in QR code for ${booking.bookingId}`}/>:error?<div className="alert error">{error}</div>:<p>Generating secure QR code...</p>}<small>Show this code to parking staff. It can only be used once during your reservation time.</small></section>;
}

function BookingInvoice() {
  const { id }=useParams();
  const [booking,setBooking]=useState(null);
  const [payments,setPayments]=useState([]);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    Promise.all([api.get(`/bookings/${id}`),api.get(`/payments/bookings/${id}`)])
      .then(([bookingResponse,paymentResponse])=>{if(active){setBooking(bookingResponse.data);setPayments(paymentResponse.data)}})
      .catch(e=>{if(active)setError(e.response?.data?.message||'Unable to load reservation receipt')});
    return ()=>{active=false};
  },[id]);
  if(error)return <div className="receipt-message"><div className="alert error">{error}</div><NavLink className="btn ghost" to="/bookings">Back to bookings</NavLink></div>;
  if(!booking)return <div className="receipt-message">Loading receipt...</div>;
  const date=new Date(`${booking.bookingDate}T12:00:00`).toLocaleDateString(undefined,{year:'numeric',month:'long',day:'numeric'});
  const paid=payments.filter(payment=>payment.status==='captured').reduce((total,payment)=>total+payment.amount/100,0);
  const refunded=payments.filter(payment=>payment.status==='refunded').reduce((total,payment)=>total+payment.amount/100,0);
  return <main className="receipt-page"><div className="receipt-toolbar"><NavLink className="btn ghost" to="/bookings">← Back to bookings</NavLink><button className="btn primary" onClick={()=>window.print()}>Print / Save PDF</button></div>
    <article className="receipt"><header className="receipt-header"><Logo/><div><span className="eyebrow">PARKING RESERVATION</span><h1>Booking receipt</h1></div></header>
      <div className="receipt-id"><div><small>BOOKING ID</small><b>{booking.bookingId}</b></div><span className={`badge ${booking.bookingStatus}`}>{booking.bookingStatus}</span></div>
      <section className="receipt-section"><h2>Reservation details</h2><div className="receipt-grid">
        <div><small>Booked by</small><b>{booking.userId?.name||'SmartPark user'}</b></div>
        <div><small>Campus location</small><b>{booking.parkingSlotId?.location||'—'}</b></div>
        <div><small>Parking slot</small><b>{booking.parkingSlotId?.slotNumber||'—'} · {booking.parkingSlotId?.vehicleType||'Any'}</b></div>
        <div><small>Reservation date</small><b>{date}</b></div>
        <div><small>Entry time</small><b>{booking.startTime}</b></div>
        <div><small>Expected exit</small><b>{booking.endTime}</b></div>
        <div><small>Vehicle registration</small><b>{booking.vehicleNumber}</b></div>
        {booking.actualEntryTime&&<div><small>Actual check-in</small><b>{new Date(booking.actualEntryTime).toLocaleString()}</b></div>}
        {booking.actualExitTime&&<div><small>Actual release</small><b>{new Date(booking.actualExitTime).toLocaleString()}</b></div>}
      </div></section>
      <section className="receipt-section"><h2>Payment breakdown</h2><div className="receipt-grid">
        <div><small>Parking ({booking.priceBreakdown?.durationHours||0} hours × ₹{booking.priceBreakdown?.hourlyRate||0}/hour)</small><b>₹{Number(booking.priceBreakdown?.grossParkingFee||0).toFixed(2)}</b></div>
        {booking.priceBreakdown?.monthlyPassDiscount>0&&<div><small>Monthly pass discount</small><b>−₹{Number(booking.priceBreakdown.monthlyPassDiscount).toFixed(2)}</b></div>}
        {booking.priceBreakdown?.chargingFee>0&&<div><small>EV charging</small><b>₹{Number(booking.priceBreakdown.chargingFee).toFixed(2)}</b></div>}
        {booking.priceBreakdown?.discount>0&&<div><small>Coupon discount</small><b>−₹{Number(booking.priceBreakdown.discount).toFixed(2)}</b></div>}
        {booking.priceBreakdown?.lateFee>0&&<div><small>Late exit charge</small><b>₹{Number(booking.priceBreakdown.lateFee).toFixed(2)}</b></div>}
        <div><small>Amount due</small><b>₹{Number(booking.paymentDueAmount||0).toFixed(2)}</b></div>
        <div><small>Paid</small><b>₹{paid.toFixed(2)}</b></div>
        {refunded>0&&<div><small>Refunded</small><b>₹{refunded.toFixed(2)}</b></div>}
        <div><small>Payment status</small><b>{booking.paymentStatus}</b></div>
      </div></section>
      <ReservationQr booking={booking}/>
      <footer>SmartPark reservation and payment receipt. Prices are stored with the reservation at booking time.</footer>
    </article>
  </main>;
}

function AdminDashboard() {
  const [data,setData]=useState(null);
  const [error,setError]=useState('');
  const load=useCallback(()=>api.get('/admin/dashboard').then(r=>{setData(r.data);setError('')}).catch(e=>setError(e.response?.data?.message||'Unable to load admin dashboard')),[]);
  useEffect(()=>{
    load();
    const timer=setInterval(load,10000);
    return()=>clearInterval(timer);
  },[load]);
  return <DashboardLayout admin><div className="page-title"><div><span>ADMIN OVERVIEW</span><h1>Campus overview</h1></div><NavLink className="btn primary" to="/admin/slots">Manage parking</NavLink></div>
    {error&&<div className="alert error">{error}</div>}
    <div className="stats"><Stat label="Total users" value={data?.totalUsers??'-'} tone="blue" to="/admin/users"/><Stat label="Total slots" value={data?.totalSlots??'-'} tone="orange" to="/admin/slots"/><Stat label="Available" value={data?.availableSlots??'-'} tone="green" to="/admin/slots?status=available"/><Stat label="Occupied" value={data?.occupiedSlots??'-'} tone="red" to="/admin/slots?status=occupied"/><Stat label="Reservations" value={data?.totalBookings??'-'} tone="blue" to="/admin/bookings"/><Stat label="Daily revenue" value={`₹${Number(data?.dailyRevenue||0).toFixed(2)}`} tone="green" to="/admin/payments"/><Stat label="Weekly revenue" value={`₹${Number(data?.weeklyRevenue||0).toFixed(2)}`} tone="orange" to="/admin/payments"/><Stat label="Monthly revenue" value={`₹${Number(data?.monthlyRevenue||0).toFixed(2)}`} tone="red" to="/admin/payments"/></div>
    {!error&&<AvailabilityCounts availability={data}/>}
    <section className="panel"><div className="panel-head"><h3>Recent bookings</h3><span>{data?.activeReservations??0} active</span></div><BookingTable compact bookings={data?.recentBookings||[]} /></section>
  </DashboardLayout>;
}

function AdminSlots() {
  const [searchParams]=useSearchParams();
  const requestedStatus=searchParams.get('status');
  const [statusFilter,setStatusFilter]=useState(['available','reserved','occupied','maintenance'].includes(requestedStatus)?requestedStatus:'all');
  const emptyForm={slotNumber:'',vehicleType:'Car',location:'Main Campus',zone:'',status:'available',evChargingAvailable:false};
  const zones=CAMPUS_ZONES;
  const [slots,setSlots]=useState([]);const [availability,setAvailability]=useState(null);const [form,setForm]=useState(emptyForm);const [editing,setEditing]=useState(null);const [error,setError]=useState('');const [loading,setLoading]=useState(true);
  const load=useCallback(()=>api.get('/slots/availability',{params:{includeSlots:true}}).then(({data})=>{setAvailability(data);setSlots(data.slots);setError('')}).catch(e=>setError(e.response?.data?.message||'Unable to load slots')).finally(()=>setLoading(false)),[]);
  useEffect(()=>{load();const timer=setInterval(load,10000);return()=>clearInterval(timer)},[load]);
  const visibleSlots=statusFilter==='all'?slots:slots.filter(slot=>slot.status===statusFilter);
  const submit=async e=>{
    e.preventDefault();setError('');
    try{
      const payload={...form,zone:form.zone||null};
      if(editing)await api.put(`/slots/${editing}`,payload);else await api.post('/slots',payload);
      setForm(emptyForm);setEditing(null);load();
    }catch(e){setError(e.response?.data?.message||'Unable to save slot')}
  };
  const edit=s=>{setEditing(s._id);setForm({slotNumber:s.slotNumber,vehicleType:s.vehicleType,location:s.location,zone:getCampusZone(s),status:s.status,evChargingAvailable:Boolean(s.evChargingAvailable)})};
  const remove=async s=>{if(!window.confirm(`Delete slot ${s.slotNumber}?`))return;try{await api.delete(`/slots/${s._id}`);load()}catch(e){setError(e.response?.data?.message||'Unable to delete slot')}};
  return <DashboardLayout admin>
    <div className="page-title"><div><span>CAPACITY</span><h1>Parking management</h1></div></div>
    {error&&<div className="alert error">{error}</div>}
    {!error&&<AvailabilityCounts availability={availability}/>}
    <div className="admin-layout">
      <section className="panel"><div className="panel-head"><div><span className="panel-kicker">LIVE INVENTORY</span><h3>All parking slots</h3></div><select aria-label="Filter managed slots" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="all">All statuses ({slots.length})</option><option value="available">Available</option><option value="reserved">Reserved</option><option value="occupied">Occupied</option><option value="maintenance">Maintenance</option></select></div>
        {loading?<div className="empty">Loading parking slots…</div>:<div className="slot-grid admin-grid">{visibleSlots.map(s=><article className={`slot-card admin-slot ${s.status}`} key={s._id}><span className="slot-status">{s.status}</span><strong>{s.slotNumber}</strong><small>{s.location}{getCampusZone(s)?(getCampusZone(s)!==s.location?` · ${getCampusZone(s)}`:''):' · Zone unassigned'} · {s.vehicleType}</small><div><button onClick={()=>edit(s)}>Edit</button><button onClick={()=>remove(s)} className="delete">Delete</button></div></article>)}</div>}
        {!loading&&!visibleSlots.length&&<div className="empty">No slots match this status.</div>}
      </section>
      <section className="panel form-panel"><span className="panel-kicker">SLOT DETAILS</span><h3>{editing?'Edit slot':'Add parking slot'}</h3><form onSubmit={submit}>
        <label>Slot number<input value={form.slotNumber} onChange={e=>setForm({...form,slotNumber:e.target.value})} required/></label>
        <label>Vehicle type<select value={form.vehicleType} onChange={e=>setForm({...form,vehicleType:e.target.value})}><option>Car</option><option>Bike</option><option>SUV</option><option>Electric Vehicle</option><option>Truck</option><option>Bus</option><option>Auto</option><option>Any</option></select></label>
        <label>Location<input value={form.location} onChange={e=>setForm({...form,location:e.target.value})} required/></label>
        <label>Campus zone<select value={form.zone} onChange={e=>setForm({...form,zone:e.target.value})} required><option value="">Select a zone</option>{zones.map(zone=><option key={zone}>{zone}</option>)}</select></label>
        <label>Status<select value={form.status} onChange={e=>setForm({...form,status:e.target.value})}><option value="available">Available</option><option value="occupied">Occupied</option><option value="reserved">Reserved</option><option value="maintenance">Maintenance</option></select></label>
        <label className="checkbox-label"><input type="checkbox" checked={form.evChargingAvailable} onChange={e=>setForm({...form,evChargingAvailable:e.target.checked})}/>EV charging available</label>
        <button className="btn primary wide" disabled={loading}>{editing?'Update slot':'Add parking slot'}</button>
        {editing&&<button type="button" className="btn ghost wide" onClick={()=>{setEditing(null);setForm(emptyForm)}}>Cancel edit</button>}
      </form></section>
    </div>
  </DashboardLayout>;
}

function AdminEvSlots() {
  const [slots,setSlots]=useState([]);const [form,setForm]=useState({slotNumber:'',location:'Main Library'});const [error,setError]=useState('');const [message,setMessage]=useState('');
  const load=()=>api.get('/slots').then(({data})=>setSlots(data.filter(slot=>slot.evChargingAvailable))).catch(e=>setError(e.response?.data?.message||'Unable to load EV charging slots'));
  useEffect(()=>{load()},[]);
  const add=async e=>{e.preventDefault();setError('');setMessage('');try{await api.post('/slots',{...form,vehicleType:'Electric Vehicle',evChargingAvailable:true,status:'available'});setForm({slotNumber:'',location:'Main Library'});setMessage('EV charging slot added');load()}catch(e){setError(e.response?.data?.message||'Unable to add EV charging slot')}};
  const updateStatus=async(slot,status)=>{try{await api.put(`/slots/${slot._id}`,{status});load()}catch(e){setError(e.response?.data?.message||'Unable to update EV slot')}};
  const remove=async slot=>{if(!window.confirm(`Delete EV charging slot ${slot.slotNumber}?`))return;try{await api.delete(`/slots/${slot._id}`);load()}catch(e){setError(e.response?.data?.message||'Unable to delete EV slot')}};
  return <DashboardLayout admin><div className="page-title"><div><span>CHARGING NETWORK</span><h1>EV charging slots</h1></div></div>{error&&<div className="alert error">{error}</div>}{message&&<div className="alert">{message}</div>}
    <div className="admin-layout"><section className="panel"><div className="panel-head"><h3>Charging bay availability</h3><span>{slots.filter(slot=>slot.status==='available').length} available</span></div><div className="slot-grid admin-grid">{slots.map(slot=><article className={`slot-card admin-slot ${slot.status}`} key={slot._id}><span className="slot-status">{slot.status}</span><strong>{slot.slotNumber}</strong><small>{slot.location} · EV charging</small><div><select aria-label={`Set ${slot.slotNumber} status`} value={slot.status} onChange={e=>updateStatus(slot,e.target.value)}><option value="available">Available</option><option value="maintenance">Maintenance</option><option value="reserved">Reserved</option><option value="occupied">Occupied</option></select><button className="delete" onClick={()=>remove(slot)}>Delete</button></div></article>)}</div>{!slots.length&&<div className="empty">No EV charging slots have been added.</div>}</section>
      <form className="panel form-panel" onSubmit={add}><h3>Add EV charging slot</h3><label>Slot number<input value={form.slotNumber} onChange={e=>setForm({...form,slotNumber:e.target.value})} required/></label><label>Parking location<input value={form.location} onChange={e=>setForm({...form,location:e.target.value})} required/></label><button className="btn primary wide">Add charging slot</button></form>
    </div>
  </DashboardLayout>;
}

function AdminUsers() {
  const [users,setUsers]=useState([]);
  const [error,setError]=useState('');
  const load=()=>api.get('/admin/users').then(r=>setUsers(r.data)).catch(e=>setError(e.response?.data?.message||'Unable to load users'));
  useEffect(()=>{load()},[]);
  const toggle=async user=>{try{await api.put(`/admin/users/${user._id}/status`,{isActive:!user.isActive});load()}catch(e){setError(e.response?.data?.message||'Unable to update account')}};
  return <DashboardLayout admin><div className="page-title"><div><span>COMMUNITY</span><h1>Registered users</h1></div></div>{error&&<div className="alert error">{error}</div>}<section className="panel"><div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Student ID</th><th>Phone</th><th>Joined</th><th>Account</th><th/></tr></thead><tbody>{users.map(u=><tr key={u._id}><td><b>{u.name}</b></td><td>{u.email}</td><td>{u.studentId||'-'}</td><td>{u.phone||'-'}</td><td>{new Date(u.createdAt).toLocaleDateString()}</td><td>{u.isActive?'Active':'Disabled'}</td><td><button className={`table-btn ${u.isActive?'danger':''}`} onClick={()=>toggle(u)}>{u.isActive?'Disable':'Enable'}</button></td></tr>)}</tbody></table></div></section></DashboardLayout>;
}

function AdminBookings() {
  const [bookings,setBookings]=useState([]);
  const load=()=>api.get('/admin/bookings').then(r=>setBookings(r.data)).catch(()=>{});
  useEffect(()=>{load()},[]);
  return <DashboardLayout admin><div className="page-title"><div><span>ACTIVITY</span><h1>All reservations</h1></div></div><section className="panel"><BookingTable bookings={bookings} refresh={load}/></section></DashboardLayout>;
}

function AdminReports() {
  const today=localDateString(new Date());
  const [range,setRange]=useState({from:`${today.slice(0,7)}-01`,to:today});
  const [report,setReport]=useState(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  const load=async(e)=>{
    e?.preventDefault();
    setLoading(true);setError('');
    try{const {data}=await api.get('/admin/reports',{params:range});setReport(data)}
    catch(e){setError(e.response?.data?.message||'Unable to load report')}
    finally{setLoading(false)}
  };
  useEffect(()=>{load()},[]);
  const maxDaily=Math.max(1,...(report?.dailyBookings||[]).map(item=>item.count));
  const maxSlot=Math.max(1,...(report?.mostUsedSlots||[]).map(item=>item.bookings));
  return <DashboardLayout admin><div className="page-title"><div><span>ANALYTICS</span><h1>Parking reports</h1></div></div>
    <form className="panel report-filter" onSubmit={load}><label>From<input type="date" value={range.from} max={range.to} onChange={e=>setRange({...range,from:e.target.value})}/></label><label>To<input type="date" value={range.to} min={range.from} max={today} onChange={e=>setRange({...range,to:e.target.value})}/></label><button className="btn primary" disabled={loading}>{loading?'Loading...':'Apply range'}</button></form>
    {error&&<div className="alert error">{error}</div>}
    <div className="stats report-stats"><Stat label="Reservations" value={report?.totalBookings??'-'} tone="blue"/><Stat label="Revenue" value={`₹${Number(report?.revenue||0).toFixed(2)}`} tone="green"/><Stat label="Reserved" value={report?.statuses?.reserved??0} tone="orange"/><Stat label="Occupied" value={report?.statuses?.occupied??0} tone="red"/><Stat label="Completed" value={report?.statuses?.completed??0} tone="blue"/></div>
    <div className="report-grid"><section className="panel"><div className="panel-head"><h3>Bookings by day</h3></div>{report?.dailyBookings?.length? <div className="bar-list">{report.dailyBookings.map(item=><div className="bar-row" key={item.date}><span>{item.date}</span><div className="bar-track"><i style={{width:`${Math.max(4,item.count/maxDaily*100)}%`}}/></div><b>{item.count}</b></div>)}</div>:<div className="empty">No reservations in this date range.</div>}</section>
      <section className="panel"><div className="panel-head"><h3>Most-used slots</h3></div>{report?.mostUsedSlots?.length?<div className="bar-list">{report.mostUsedSlots.map(item=><div className="bar-row slot-bar" key={`${item.slotNumber}-${item.location}`}><span>{item.slotNumber}<small>{item.location}</small></span><div className="bar-track"><i style={{width:`${Math.max(4,item.bookings/maxSlot*100)}%`}}/></div><b>{item.bookings}</b></div>)}</div>:<div className="empty">No slot usage to report.</div>}</section>
    </div>
  </DashboardLayout>;
}

function PaymentsPage({ admin=false }) {
  const [payments,setPayments]=useState([]);const [error,setError]=useState('');const [loading,setLoading]=useState(true);
  useEffect(()=>{
    api.get(admin?'/payments':'/payments/mine').then(r=>{setPayments(r.data);setError('')})
      .catch(e=>setError(e.response?.data?.message||'Unable to load payment history'))
      .finally(()=>setLoading(false));
  },[admin]);
  return <DashboardLayout admin={admin}><div className="page-title"><div><span>PAYMENTS</span><h1>{admin?'Payment history':'My payments'}</h1></div></div>{error&&<div className="alert error">{error}</div>}
    <section className="panel"><div className="table-wrap"><table><thead><tr>{admin&&<th>User</th>}<th>Reference</th><th>Amount</th><th>Payment ID</th><th>Status</th><th>Paid at</th></tr></thead><tbody>
      {payments.map(payment=><tr key={payment._id}>{admin&&<td>{payment.userId?.name}<br/><small>{payment.userId?.email}</small></td>}<td>{payment.bookingId?.bookingId||'Monthly pass'}{payment.bookingId&&<><br/><NavLink className="table-btn receipt-link" to={`/bookings/${payment.bookingId._id}/invoice`}>Receipt</NavLink></>}</td><td>₹{(payment.amount/100).toFixed(2)}</td><td>{payment.razorpayPaymentId||'—'}</td><td><span className={`badge ${payment.status}`}>{payment.status}</span></td><td>{payment.paidAt?new Date(payment.paidAt).toLocaleString():'—'}</td></tr>)}
      {loading&&<tr><td colSpan={admin?6:5} className="empty">Loading payment history…</td></tr>}
      {!loading&&!payments.length&&<tr><td colSpan={admin?6:5} className="empty">No payment records yet.</td></tr>}
    </tbody></table></div></section>
  </DashboardLayout>;
}

function MonthlyPassPage() {
  const [pricing,setPricing]=useState(null);const [passes,setPasses]=useState([]);const [error,setError]=useState('');const [loading,setLoading]=useState(false);
  const load=()=>Promise.all([api.get('/pricing'),api.get('/subscriptions/mine')]).then(([a,b])=>{setPricing(a.data);setPasses(b.data);setError('')}).catch(e=>setError(e.response?.data?.message||'Unable to load monthly pass information'));
  useEffect(()=>{load()},[]);
  const buy=async()=>{setLoading(true);setError('');try{await api.post('/subscriptions');await load()}catch(e){setError(e.response?.data?.message||'Unable to start monthly pass')}finally{setLoading(false)}};
  const active=passes.find(pass=>pass.status==='active');
  const pending=passes.find(pass=>pass.status==='pending_payment');
  return <DashboardLayout><div className="page-title"><div><span>MEMBERSHIP</span><h1>Monthly parking pass</h1></div></div>{error&&<div className="alert error">{error}</div>}
    <section className="panel pass-offer"><div><span className="eyebrow">ONE MONTH</span><h2>Campus parking access</h2><p>An active pass covers parking fees on eligible reservations. EV charging and late-exit fees are billed separately.</p><b className="pass-price">₹{Number(pricing?.monthlyPassPrice||0).toFixed(2)}</b></div>
      {active?<div className="alert">Active through {active.expiresOn}</div>:pending?<PayButton orderPath={`/payments/subscriptions/${pending._id}/order`} onPaid={load} label="Pay for monthly pass"/>:<button className="btn primary" onClick={buy} disabled={loading||!pricing}>{loading?'Starting...':'Purchase pass'}</button>}
    </section>
    <section className="panel"><div className="panel-head"><h3>Pass history</h3></div><div className="table-wrap"><table><thead><tr><th>Status</th><th>Valid from</th><th>Valid through</th><th>Price</th><th>Created</th></tr></thead><tbody>{passes.map(pass=><tr key={pass._id}><td><span className={`badge ${pass.status}`}>{pass.status}</span></td><td>{pass.startsOn||'—'}</td><td>{pass.expiresOn||'—'}</td><td>₹{Number(pass.price).toFixed(2)}</td><td>{new Date(pass.createdAt).toLocaleDateString()}</td></tr>)}{!passes.length&&<tr><td colSpan="5" className="empty">No passes purchased yet.</td></tr>}</tbody></table></div></section>
  </DashboardLayout>;
}

function getNotificationPresentation(item) {
  const type=item.type||'system';
  const text=`${item.title||''} ${item.message||''}`.toLowerCase();
  if(type==='announcement'||(type==='system'&&/maintenance|campus announcement/.test(text)))return {category:'announcements',label:'Announcement',icon:'megaphone'};
  if(type==='reminder'||(type==='expiry'&&/reminder|expiring|within 30 minutes|starts within/.test(text)))return {category:'reminders',label:'Reminder',icon:'clock'};
  if(['payment','subscription','late_exit'].includes(type)||/payment|refund/.test(text))return {category:'payments',label:'Payment',icon:'payments'};
  if(['booking','cancellation','expiry'].includes(type))return {category:'bookings',label:'Booking',icon:'bookings'};
  return {category:'system',label:'System update',icon:'notifications'};
}

function getNotificationDestination(item) {
  const bookingId=item.bookingId?._id||item.bookingId;
  if(bookingId)return `/bookings/${bookingId}/invoice`;
  if(item.type==='subscription')return '/passes';
  if(item.type==='payment')return '/payments';
  if(item.type==='announcement')return '/map';
  if(item.type==='system')return '/feedback';
  return '/bookings';
}

function formatNotificationDate(value) {
  const date=new Date(value);
  return Number.isNaN(date.getTime())?'Date unavailable':date.toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
}

function NotificationsPage() {
  const [items,setItems]=useState([]);const [error,setError]=useState('');const [loading,setLoading]=useState(true);
  const [filter,setFilter]=useState('all');const [search,setSearch]=useState('');
  const [processingId,setProcessingId]=useState('');const [markingAll,setMarkingAll]=useState(false);
  const load=useCallback(()=>api.get('/engagement/notifications').then(r=>{setItems(r.data);setError('')}).catch(e=>setError(e.response?.data?.message||'Unable to load notifications')).finally(()=>setLoading(false)),[]);
  useEffect(()=>{load()},[load]);
  const retry=()=>{setLoading(true);setError('');load()};
  const unreadCount=items.filter(item=>!item.readAt).length;
  const markRead=async id=>{
    setProcessingId(id);setError('');
    try{const {data}=await api.put(`/engagement/notifications/${id}/read`);setItems(current=>current.map(item=>item._id===id?{...item,readAt:data.readAt||new Date().toISOString()}:item))}
    catch(e){setError(e.response?.data?.message||'Unable to update notification')}
    finally{setProcessingId('')}
  };
  const markAll=async()=>{
    setMarkingAll(true);setError('');
    try{await api.put('/engagement/notifications/read-all');const readAt=new Date().toISOString();setItems(current=>current.map(item=>item.readAt?item:{...item,readAt}))}
    catch(e){setError(e.response?.data?.message||'Unable to update notifications')}
    finally{setMarkingAll(false)}
  };
  const deleteNotification=async id=>{
    if(!window.confirm('Delete this notification?'))return;
    setProcessingId(id);setError('');
    try{await api.delete(`/engagement/notifications/${id}`);setItems(current=>current.filter(item=>item._id!==id))}
    catch(e){setError(e.response?.data?.message||'Unable to delete notification')}
    finally{setProcessingId('')}
  };
  const tabs=[['all','All'],['unread','Unread'],['bookings','Bookings'],['payments','Payments'],['reminders','Reminders'],['announcements','Announcements']];
  const filteredItems=items.filter(item=>{
    const presentation=getNotificationPresentation(item);
    const matchesFilter=filter==='all'||(filter==='unread'?!item.readAt:presentation.category===filter);
    const searchable=`${item.title||''} ${item.message||''} ${item.type||''} ${item.bookingId?.bookingId||''}`.toLowerCase();
    return matchesFilter&&searchable.includes(search.trim().toLowerCase());
  });
  const hasNotifications=items.length>0;
  return <DashboardLayout><div className="notification-page"><section className="notifications-header">
    <div className="notifications-heading"><span className="panel-kicker">PERSONAL UPDATES</span><h1>Notifications</h1><p>Stay updated with your parking activities.</p></div>
    <div className="notifications-overview">
      <div className="notification-count"><span>Total notifications</span><b>{loading?'—':items.length}</b></div>
      <div className="notification-count unread-count"><span>Unread</span><b>{loading?'—':unreadCount}</b></div>
      <button className="btn primary mark-all-button" type="button" onClick={markAll} disabled={loading||unreadCount===0||markingAll}><Icon name="check" size={16}/>{markingAll?'Marking…':'Mark All as Read'}</button>
    </div>
  </section>
  {error&&<div className="alert error notification-error" role="alert"><span>{error}</span><button className="btn ghost small" type="button" onClick={retry}>Try again</button></div>}
  <section className="notification-toolbar" aria-label="Notification filters">
    <div className="notification-tabs" role="tablist" aria-label="Categories">{tabs.map(([value,label])=><button type="button" role="tab" aria-selected={filter===value} className={filter===value?'selected':''} key={value} onClick={()=>setFilter(value)}>{label}{value==='unread'&&<span>{unreadCount}</span>}</button>)}</div>
    <label className="notification-search"><Icon name="search" size={17}/><input aria-label="Search notifications" type="search" placeholder="Search notifications..." value={search} onChange={event=>setSearch(event.target.value)}/></label>
  </section>
  <section className="notification-list" aria-live="polite">
    {loading?<div className="panel notification-loading"><span className="notification-loading-icon"><Icon name="notifications" size={22}/></span><b>Loading notifications</b><span>Please wait while we check for updates.</span></div>:error&&!hasNotifications?<div className="panel notification-no-results"><span className="notification-no-results-icon"><Icon name="notifications" size={20}/></span><b>Notifications could not be loaded</b><p>Check your connection and try again.</p><button className="btn ghost small" type="button" onClick={retry}>Try again</button></div>:
      hasNotifications&&filteredItems.length?filteredItems.map(item=>{
        const presentation=getNotificationPresentation(item);
        const busy=processingId===item._id;
        return <article className={`panel notification-item${item.readAt?' read':' unread'}`} key={item._id}>
          <NavLink className={`notification-icon ${presentation.category}`} to={getNotificationDestination(item)} aria-label={`Open ${item.title}`}><Icon name={presentation.icon} size={20}/></NavLink>
          <NavLink className="notification-content" to={getNotificationDestination(item)}>
            <div className="notification-card-heading"><span className={`notification-category ${presentation.category}`}>{presentation.label}</span><span className={`notification-read-state ${item.readAt?'read':'unread'}`}>{item.readAt?'Read':'Unread'}</span></div>
            <h2>{item.title}</h2><p>{item.message}</p>
            <div className="notification-meta"><time dateTime={item.createdAt}>{formatNotificationDate(item.createdAt)}</time>{item.bookingId?.bookingId&&<span className="notification-reference">Booking <b>{item.bookingId.bookingId}</b></span>}</div>
          </NavLink>
          <div className="notification-actions">
            {!item.readAt&&<button className="notification-action mark-read" type="button" disabled={busy} onClick={()=>markRead(item._id)} aria-label={`Mark ${item.title} as read`} title="Mark as read"><Icon name="check" size={16}/></button>}
            <button className="notification-action delete-notification" type="button" disabled={busy} onClick={()=>deleteNotification(item._id)} aria-label={`Delete ${item.title}`} title="Delete notification"><Icon name="trash" size={16}/></button>
          </div>
        </article>;
      }):!hasNotifications&&!error&&!search.trim()&&filter==='all'?<div className="panel notification-empty">
        <div className="notification-empty-illustration"><span><Icon name="notifications" size={30}/></span><i><Icon name="check" size={15}/></i><b/></div>
        <span className="panel-kicker">ALL CAUGHT UP</span><h2>You're all caught up!</h2><p>You don't have any notifications right now. We'll notify you when there is an update about your parking reservations.</p><NavLink className="btn primary" to="/dashboard">View Dashboard <Icon name="arrow" size={16}/></NavLink>
      </div>:<div className="panel notification-no-results"><span className="notification-no-results-icon"><Icon name="search" size={20}/></span><b>No notifications match these filters</b><p>Try a different category or search term.</p><button className="btn ghost small" type="button" onClick={()=>{setFilter('all');setSearch('')}}>Clear filters</button></div>}
  </section></div>
  </DashboardLayout>;
}

function FeedbackPage({ admin=false }) {
  const [items,setItems]=useState([]);const [form,setForm]=useState({category:'facility',rating:5,message:''});const [responses,setResponses]=useState({});const [error,setError]=useState('');const [message,setMessage]=useState('');
  const load=()=>api.get(admin?'/engagement/feedback':'/engagement/feedback/mine').then(r=>setItems(r.data)).catch(e=>setError(e.response?.data?.message||'Unable to load feedback'));
  useEffect(()=>{load()},[admin]);
  const submit=async e=>{e.preventDefault();setError('');setMessage('');try{await api.post('/engagement/feedback',form);setForm({...form,message:''});setMessage('Feedback sent successfully');load()}catch(e){setError(e.response?.data?.message||'Unable to submit feedback')}};
  const respond=async id=>{try{await api.put(`/engagement/feedback/${id}/respond`,{response:responses[id]||''});load()}catch(e){setError(e.response?.data?.message||'Unable to send response')}};
  return <DashboardLayout admin={admin}><div className="page-title"><div><span>COMMUNITY</span><h1>{admin?'Feedback and complaints':'Feedback & support'}</h1></div></div>{error&&<div className="alert error">{error}</div>}
    {!admin&&<form className="panel feedback-form" onSubmit={submit}>{message&&<div className="alert">{message}</div>}<div className="form-grid"><label>Type<select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}><option value="facility">Facility rating</option><option value="complaint">Complaint</option><option value="suggestion">Suggestion</option></select></label><label>Rating<select value={form.rating} onChange={e=>setForm({...form,rating:Number(e.target.value)})}><option value="5">5 — Excellent</option><option value="4">4 — Good</option><option value="3">3 — Average</option><option value="2">2 — Poor</option><option value="1">1 — Very poor</option></select></label></div><label>Message<textarea rows="4" maxLength="2000" value={form.message} onChange={e=>setForm({...form,message:e.target.value})} required/></label><button className="btn primary">Submit feedback</button></form>}
    <section className="feedback-list">{items.map(item=><article className="panel feedback-item" key={item._id}><div className="panel-head"><h3>{item.category}{item.rating&&` · ${item.rating}/5`}</h3><span className={`badge ${item.status}`}>{item.status}</span></div>{admin&&<small>From {item.userId?.name} · {item.userId?.email}</small>}<p>{item.message}</p><small>{new Date(item.createdAt).toLocaleString()}</small>{item.response&&<blockquote>{item.response}</blockquote>}{admin&&item.status!=='closed'&&<div className="feedback-response"><textarea rows="2" placeholder="Reply to this feedback" value={responses[item._id]??item.response??''} onChange={e=>setResponses({...responses,[item._id]:e.target.value})}/><button className="btn primary small" onClick={()=>respond(item._id)}>Send response</button></div>}</article>)}{!items.length&&<div className="panel empty">No feedback submitted yet.</div>}</section>
  </DashboardLayout>;
}

function AdminPricing() {
  const initial={hourlyRates:{Bike:10,Car:20,SUV:30,'Electric Vehicle':15,Truck:40,Bus:50,Auto:15},evChargingRatePerHour:25,lateExitFeePerHour:50,monthlyPassPrice:3000};
  const [pricing,setPricing]=useState(initial);const [coupons,setCoupons]=useState([]);const [coupon,setCoupon]=useState({code:'',type:'percent',value:10,maxDiscount:'',usageLimit:'',validUntil:''});const [error,setError]=useState('');const [message,setMessage]=useState('');
  const load=()=>Promise.all([api.get('/pricing'),api.get('/pricing/coupons')]).then(([a,b])=>{setPricing(a.data);setCoupons(b.data)}).catch(e=>setError(e.response?.data?.message||'Unable to load pricing settings'));
  useEffect(()=>{load()},[]);
  const update=async e=>{e.preventDefault();setError('');setMessage('');try{const {data}=await api.put('/pricing',pricing);setPricing(data);setMessage('Pricing saved')}catch(e){setError(e.response?.data?.message||'Unable to save pricing')}};
  const addCoupon=async e=>{e.preventDefault();setError('');try{await api.post('/pricing/coupons',coupon);setCoupon({...coupon,code:''});setMessage('Coupon created');load()}catch(e){setError(e.response?.data?.message||'Unable to create coupon')}};
  const deleteCoupon=async id=>{if(!window.confirm('Delete this coupon?'))return;try{await api.delete(`/pricing/coupons/${id}`);load()}catch(e){setError(e.response?.data?.message||'Unable to delete coupon')}};
  const setRate=(type,value)=>setPricing(current=>({...current,hourlyRates:{...current.hourlyRates,[type]:value}}));
  return <DashboardLayout admin><div className="page-title"><div><span>REVENUE SETTINGS</span><h1>Pricing & coupons</h1></div></div>{error&&<div className="alert error">{error}</div>}{message&&<div className="alert">{message}</div>}
    <form className="panel pricing-form" onSubmit={update}><h3>Hourly prices (₹)</h3><div className="form-grid">{['Bike','Car','SUV','Electric Vehicle','Truck','Bus','Auto'].map(type=><label key={type}>{type}<input type="number" min="0" step="0.01" value={pricing.hourlyRates?.[type]??0} onChange={e=>setRate(type,Number(e.target.value))}/></label>)}<label>EV charging fee per hour<input type="number" min="0" step="0.01" value={pricing.evChargingRatePerHour??0} onChange={e=>setPricing({...pricing,evChargingRatePerHour:Number(e.target.value)})}/></label><label>Late exit fee per hour<input type="number" min="0" step="0.01" value={pricing.lateExitFeePerHour??0} onChange={e=>setPricing({...pricing,lateExitFeePerHour:Number(e.target.value)})}/></label><label>Monthly pass price<input type="number" min="0" step="0.01" value={pricing.monthlyPassPrice??0} onChange={e=>setPricing({...pricing,monthlyPassPrice:Number(e.target.value)})}/></label></div><button className="btn primary">Save pricing</button></form>
    <form className="panel coupon-form" onSubmit={addCoupon}><h3>Create promotional coupon</h3><div className="form-grid"><label>Code<input value={coupon.code} onChange={e=>setCoupon({...coupon,code:e.target.value.toUpperCase()})} required/></label><label>Discount type<select value={coupon.type} onChange={e=>setCoupon({...coupon,type:e.target.value})}><option value="percent">Percent</option><option value="fixed">Fixed ₹</option></select></label><label>Discount value<input type="number" min="0.01" step="0.01" value={coupon.value} onChange={e=>setCoupon({...coupon,value:Number(e.target.value)})} required/></label><label>Maximum discount (₹)<input type="number" min="0" step="0.01" value={coupon.maxDiscount} onChange={e=>setCoupon({...coupon,maxDiscount:e.target.value})}/></label><label>Usage limit<input type="number" min="1" value={coupon.usageLimit} onChange={e=>setCoupon({...coupon,usageLimit:e.target.value})}/></label><label>Valid until<input type="date" value={coupon.validUntil} onChange={e=>setCoupon({...coupon,validUntil:e.target.value})}/></label></div><button className="btn primary">Add coupon</button></form>
    <section className="panel"><div className="panel-head"><h3>Coupons</h3></div><div className="table-wrap"><table><thead><tr><th>Code</th><th>Discount</th><th>Usage</th><th>Valid until</th><th>Status</th><th/></tr></thead><tbody>{coupons.map(item=><tr key={item._id}><td><b>{item.code}</b></td><td>{item.type==='percent'?`${item.value}%`:`₹${item.value}`}</td><td>{item.usedCount}{item.usageLimit?` / ${item.usageLimit}`:' / unlimited'}</td><td>{item.validUntil?new Date(item.validUntil).toLocaleDateString():'No expiry'}</td><td>{item.isActive?'Active':'Inactive'}</td><td><button className="table-btn danger" onClick={()=>deleteCoupon(item._id)}>Delete</button></td></tr>)}{!coupons.length&&<tr><td colSpan="6" className="empty">No coupons configured.</td></tr>}</tbody></table></div></section>
  </DashboardLayout>;
}

function AdminQrScanner() {
  const [payload,setPayload]=useState('');const [result,setResult]=useState(null);const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;let processing=false;let scanner;
    import('html5-qrcode').then(({Html5QrcodeScanner})=>{
      if(!active)return;
      scanner=new Html5QrcodeScanner('smartpark-qr-reader',{fps:10,qrbox:{width:240,height:240},rememberLastUsedCamera:true},false);
      scanner.render(decoded=>{
        if(processing)return;
        processing=true;setPayload(decoded);setError('');
        api.post('/bookings/verify-qr',{payload:decoded}).then(({data})=>{if(active)setResult(data)})
          .catch(e=>{if(active)setError(e.response?.data?.message||'Unable to verify this QR code')})
          .finally(()=>{processing=false});
      },()=>{});
    }).catch(e=>{if(active)setError(e.message||'Unable to load QR scanner')});
    return ()=>{active=false;if(scanner)scanner.clear().catch(()=>{})};
  },[]);
  const verify=async e=>{e.preventDefault();setError('');setResult(null);try{const {data}=await api.post('/bookings/verify-qr',{payload});setResult(data)}catch(e){setError(e.response?.data?.message||'Unable to verify this QR code')}};
  return <DashboardLayout admin><div className="page-title"><div><span>PARKING STAFF</span><h1>Verify reservation QR</h1></div></div><div className="scanner-layout"><section className="panel"><h3>Scan confirmation QR</h3><p>Allow camera access to scan a confirmed reservation. A successful scan checks the vehicle in; the code cannot be reused.</p><div id="smartpark-qr-reader"/></section><section className="panel"><h3>Manual verification</h3><form onSubmit={verify}><label>QR payload<input value={payload} onChange={e=>setPayload(e.target.value)} placeholder="SMARTPARK|booking-id|token" required/></label><button className="btn primary wide">Verify and check in</button></form>{error&&<div className="alert error scanner-result">{error}</div>}{result&&<div className="alert scanner-result">✓ {result.message}<br/>Booking {result.booking.bookingId} · {result.booking.parkingSlotId?.slotNumber}</div>}</section></div></DashboardLayout>;
}

function AppRoutes() {
  return <Routes>
    <Route path="/" element={<Home/>}/>
    <Route path="/register" element={<AuthPage mode="register"/>}/>
    <Route path="/login" element={<AuthPage mode="login"/>}/>
    <Route path="/admin-login" element={<AuthPage mode="admin"/>}/>
    <Route path="/dashboard" element={<Protected><UserDashboard/></Protected>}/>
    <Route path="/slots" element={<Protected><SlotsPage/></Protected>}/>
    <Route path="/map" element={<Protected><CampusMapPage/></Protected>}/>
    <Route path="/bookings" element={<Protected><BookingsPage/></Protected>}/>
    <Route path="/bookings/:id/invoice" element={<Protected><BookingInvoice/></Protected>}/>
    <Route path="/calendar" element={<Protected><BookingCalendar/></Protected>}/>
    <Route path="/profile" element={<Protected><ProfilePage/></Protected>}/>
    <Route path="/payments" element={<Protected><PaymentsPage/></Protected>}/>
    <Route path="/passes" element={<Protected><MonthlyPassPage/></Protected>}/>
    <Route path="/notifications" element={<Protected><NotificationsPage/></Protected>}/>
    <Route path="/feedback" element={<Protected><FeedbackPage/></Protected>}/>
    <Route path="/admin" element={<Protected adminOnly><AdminDashboard/></Protected>}/>
    <Route path="/admin/slots" element={<Protected adminOnly><AdminSlots/></Protected>}/>
    <Route path="/admin/ev-slots" element={<Protected adminOnly><AdminEvSlots/></Protected>}/>
    <Route path="/admin/users" element={<Protected adminOnly><AdminUsers/></Protected>}/>
    <Route path="/admin/bookings" element={<Protected adminOnly><AdminBookings/></Protected>}/>
    <Route path="/admin/reports" element={<Protected adminOnly><AdminReports/></Protected>}/>
    <Route path="/admin/pricing" element={<Protected adminOnly><AdminPricing/></Protected>}/>
    <Route path="/admin/payments" element={<Protected adminOnly><PaymentsPage admin/></Protected>}/>
    <Route path="/admin/scan" element={<Protected adminOnly><AdminQrScanner/></Protected>}/>
    <Route path="/admin/feedback" element={<Protected adminOnly><FeedbackPage admin/></Protected>}/>
    <Route path="*" element={<Navigate to="/" replace/>}/>
  </Routes>;
}

export default function App(){return <AuthProvider><BrowserRouter basename={import.meta.env.BASE_URL}><AppRoutes/></BrowserRouter></AuthProvider>}
