import { useState } from 'react';
import { Link } from 'react-router-dom';
import { usePageTitle } from '../components/Layout';
import { PageHeader } from '../components/PageHeader';
import { maintenanceData, siteConfig } from '../data/site';

export function OrderTrackingPage() {
  usePageTitle('Order Tracking');
  const [orderId, setOrderId] = useState('');
  const [email, setEmail] = useState('');
  const [result, setResult] = useState(null);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!orderId.trim() || !email.trim()) {
      setResult({ type: 'error', text: 'Please enter a valid Order ID and Billing email.' });
      return;
    }
    setResult({
      type: 'error',
      text: `Sorry, order #${orderId.trim()} could not be found. Please check your confirmation email or contact our 24/7 Customer Service.`,
    });
  };

  return (
    <>
      <PageHeader
        title="Order Tracking"
        breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Order Tracking' }]}
      />
      <div className="cw-container cw-container--narrow">
        <div className="cw-card">
          <p style={{ fontWeight: 600, color: '#111827', marginTop: 0 }}>
            To track your order please enter your Order ID in the box below and press the &ldquo;Track&rdquo;
            button. This was given to you on your receipt and in the confirmation email you should have received.
          </p>
          <form className="cw-form" onSubmit={handleSubmit} noValidate>
            <div className="cw-field">
              <label htmlFor="track-order-id" className="cw-field__label">
                Order ID <span className="cw-field__req">*</span>
              </label>
              <input
                id="track-order-id"
                type="text"
                required
                className="cw-input"
                placeholder="Found in your order confirmation email."
                value={orderId}
                onChange={(e) => setOrderId(e.target.value)}
              />
            </div>
            <div className="cw-field">
              <label htmlFor="track-billing-email" className="cw-field__label">
                Billing email <span className="cw-field__req">*</span>
              </label>
              <input
                id="track-billing-email"
                type="email"
                autoComplete="email"
                required
                className="cw-input"
                placeholder="Email you used during checkout."
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <button type="submit" className="cw-btn">
                Track
              </button>
            </div>
            <div role="status" aria-live="polite">
              {result && (
                <p className={`cw-form__status cw-form__status--${result.type}`} style={{ margin: 0 }}>
                  {result.text}
                </p>
              )}
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

export function CartPage() {
  usePageTitle('Cart');
  return (
    <>
      <PageHeader title="Cart" breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Cart' }]} />
      <div className="cw-container cw-container--narrow">
        <div className="cw-empty">
          <p className="cw-empty__text">Your cart is currently empty.</p>
          <Link to="/our-menu" className="cw-btn">
            Return to Our Menu
          </Link>
        </div>
      </div>
    </>
  );
}

export function CheckoutPage() {
  usePageTitle('Checkout');
  return (
    <>
      <PageHeader title="Checkout" breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Checkout' }]} />
      <div className="cw-container cw-container--narrow">
        <div className="cw-empty">
          <p className="cw-empty__text">Checkout is not available whilst your cart is empty.</p>
          <Link to="/our-menu" className="cw-btn">
            Explore Our Menu
          </Link>
        </div>
      </div>
    </>
  );
}

export function WishlistPage() {
  usePageTitle('Wishlist');
  return (
    <>
      <PageHeader title="Wishlist" breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Wishlist' }]} />
      <div className="cw-container cw-container--narrow">
        <div className="cw-empty">
          <p className="cw-empty__text">Your wishlist is currently empty.</p>
          <Link to="/our-menu" className="cw-btn">
            Browse Our Menu
          </Link>
        </div>
      </div>
    </>
  );
}

export function MyAccountPage() {
  usePageTitle('My account');
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [msg, setMsg] = useState(null);

  const handleLogin = (e) => {
    e.preventDefault();
    if (!user.trim() || !pass) {
      setMsg({ type: 'error', text: 'Please enter both username/email and password.' });
      return;
    }
    setMsg({
      type: 'error',
      text: 'This is a standalone React client clone; account login requires the live backend.',
    });
  };

  return (
    <>
      <PageHeader title="My account" breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'My account' }]} />
      <div className="cw-container cw-container--narrow">
        <div className="cw-card">
          <h2 className="cw-contact-heading">Login</h2>
          <form className="cw-form" onSubmit={handleLogin} noValidate>
            <div className="cw-field">
              <label htmlFor="acc-user" className="cw-field__label">
                Username or email address <span className="cw-field__req">*</span>
              </label>
              <input
                id="acc-user"
                type="text"
                autoComplete="username"
                required
                className="cw-input"
                value={user}
                onChange={(e) => setUser(e.target.value)}
              />
            </div>
            <div className="cw-field">
              <label htmlFor="acc-pass" className="cw-field__label">
                Password <span className="cw-field__req">*</span>
              </label>
              <input
                id="acc-pass"
                type="password"
                autoComplete="current-password"
                required
                className="cw-input"
                value={pass}
                onChange={(e) => setPass(e.target.value)}
              />
            </div>
            <div>
              <button type="submit" className="cw-btn">
                Log in
              </button>
            </div>
            <div role="status" aria-live="polite">
              {msg && (
                <p className={`cw-form__status cw-form__status--${msg.type}`} style={{ margin: 0 }}>
                  {msg.text}
                </p>
              )}
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

export function BrandsPage() {
  usePageTitle('Brands');
  return (
    <>
      <PageHeader title="Brands" breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Brands' }]} />
      <div className="cw-container cw-container--narrow">
        <div className="cw-card" style={{ textAlign: 'center' }}>
          <img
            src={siteConfig.logo}
            alt={siteConfig.name}
            width="120"
            height="120"
            style={{ margin: '0 auto 16px' }}
          />
          <h2 style={{ margin: '0 0 8px', color: 'var(--cw-navy)' }}>Semampire Coffee</h2>
          <p style={{ margin: '0 0 20px', fontWeight: 600, color: '#1f242d' }}>
            Street Slow Bar &amp; Coffee Space · @semampire &amp; @semampiresubud
          </p>
          <Link to="/our-menu" className="cw-btn">
            Explore Our Menu
          </Link>
        </div>
      </div>
    </>
  );
}

export function MaintenancePage() {
  usePageTitle('Maintenance Mode');
  return (
    <div className="cw-container cw-container--narrow" style={{ paddingBlock: 64 }}>
      <div className="cw-card" style={{ textAlign: 'center' }}>
        <img
          src={siteConfig.logo}
          alt={siteConfig.name}
          width="110"
          height="110"
          style={{ margin: '0 auto 20px' }}
        />
        <h1 style={{ margin: '0 0 14px', color: 'var(--cw-navy)' }}>{maintenanceData.title}</h1>
        <p style={{ fontWeight: 600, color: '#111827', maxWidth: 540, margin: '0 auto 26px' }}>
          {maintenanceData.description}
        </p>
        <Link to="/" className="cw-btn">
          Back to Home
        </Link>
      </div>
    </div>
  );
}
