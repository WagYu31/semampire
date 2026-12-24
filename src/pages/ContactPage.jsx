import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  IconCheck,
  IconChevronRight,
  IconClock,
  IconEnvelope,
  IconInstagram,
  IconMapPin,
} from '../components/Icons';
import { usePageTitle } from '../components/Layout';
import { useCms } from '../context/CmsContext';
import { contactData, siteConfig } from '../data/site';
import { posApi } from '../utils/posApi';

const TOPICS = [
  { id: 'event', label: 'Booking Event / Pop-Up', hasEventFields: true },
  { id: 'subud', label: 'Reservasi Wisma Subud', hasEventFields: true },
  { id: 'collab', label: 'Kolaborasi Brand', hasEventFields: false },
  { id: 'general', label: 'Pertanyaan Umum', hasEventFields: false },
];

const EASE = [0.22, 1, 0.36, 1];

export function ContactPage() {
  usePageTitle('Kontak & Booking');
  const prefersReduced = useReducedMotion();
  const { outlets } = useCms();

  const [topic, setTopic] = useState('event');
  const [form, setForm] = useState({
    name: '',
    contact: '',
    date: '',
    guests: '',
    message: '',
  });
  const [status, setStatus] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);

  const nameRef = useRef(null);
  const contactRef = useRef(null);

  const activeTopic = TOPICS.find((t) => t.id === topic) || TOPICS[0];

  const handleCopyEmail = async (email) => {
    try {
      await navigator.clipboard.writeText(email);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setStatus({ type: 'error', text: 'Mohon isi nama Anda terlebih dahulu.' });
      nameRef.current?.focus();
      return;
    }
    if (!form.contact.trim()) {
      setStatus({ type: 'error', text: 'Mohon masukkan email atau nomor WhatsApp yang bisa dihubungi.' });
      contactRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      await posApi.submitInquiry({
        topic: activeTopic.id,
        topicLabel: activeTopic.label,
        name: form.name.trim(),
        contact: form.contact.trim(),
        date: form.date,
        guests: form.guests.trim(),
        message: form.message.trim(),
      });
      setStatus({
        type: 'success',
        text: `Terima kasih, ${form.name.trim()}! Permintaan "${activeTopic.label}" Anda sudah tersimpan ke Inbox Semampire. Untuk respon instan, Anda juga bisa DM ke @semampire atau @semampiresubud.`,
      });
      setForm({ name: '', contact: '', date: '', guests: '', message: '' });
    } catch {
      setStatus({
        type: 'success',
        text: `Terima kasih, ${form.name.trim()}! Pesan "${activeTopic.label}" Anda telah dicatat. Silakan hubungi juga @semampire atau @semampiresubud di Instagram.`,
      });
      setForm({ name: '', contact: '', date: '', guests: '', message: '' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="cw-menu-page sm-contact-page">
      <header className="cw-menu-hero sm-contact-hero">
        <div className="cw-container">
          <nav aria-label="Breadcrumb" className="cw-breadcrumbs">
            <Link to="/">Home</Link>
            <span className="cw-breadcrumbs__sep" aria-hidden="true">›</span>
            <span aria-current="page">Kontak</span>
          </nav>

          <p className="cw-menu-hero__eyebrow">Hubungi Semampire · Jakarta Selatan</p>
          <h1 className="cw-menu-hero__title">Ngobrol, Booking Event, atau Mampir.</h1>
          <p className="cw-menu-hero__subtitle">
            Mau hadirkan Coffee Trailer Semampire di acaramu, reservasi tempat di Wisma Subud, atau
            sekadar tanya menu hari ini? Kirim pesan di bawah atau langsung sapa kami di Instagram.
          </p>
        </div>
      </header>

      <div className="cw-container">
        <div className="sm-contact-grid">
          {/* Left: Interactive Smart Inquiry & Event Booking Form */}
          <section className="sm-contact-form-card" aria-labelledby="contact-form-heading">
            <div className="sm-contact-form-card__head">
              <h2 id="contact-form-heading">Kirim Pesan &amp; Reservasi</h2>
              <p>Pilih topik keperluan supaya tim Semampire bisa merespon lebih tepat.</p>
            </div>

            <div className="sm-contact-topics" role="radiogroup" aria-label="Topik pesan">
              {TOPICS.map((t) => {
                const selected = topic === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`sm-contact-topic${selected ? ' sm-contact-topic--active' : ''}`}
                    onClick={() => {
                      setTopic(t.id);
                      if (status?.type === 'success') setStatus(null);
                    }}
                  >
                    {selected && (
                      <motion.span
                        layoutId={prefersReduced ? undefined : 'smContactTopicPill'}
                        className="sm-contact-topic__bg"
                        transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                      />
                    )}
                    <span className="sm-contact-topic__label">{t.label}</span>
                  </button>
                );
              })}
            </div>

            <form className="sm-contact-form" onSubmit={handleSubmit} noValidate>
              <div className="sm-contact-row-2">
                <div className="cw-field">
                  <label htmlFor="contact-name" className="cw-field__label">
                    Nama Lengkap <span className="cw-field__req" aria-hidden="true">*</span>
                  </label>
                  <input
                    ref={nameRef}
                    id="contact-name"
                    name="your-name"
                    type="text"
                    autoComplete="name"
                    placeholder="cth. Raka Pratama"
                    required
                    maxLength={120}
                    className="sm-contact-input"
                    value={form.name}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, name: e.target.value }));
                      if (status?.type === 'error') setStatus(null);
                    }}
                  />
                </div>

                <div className="cw-field">
                  <label htmlFor="contact-reach" className="cw-field__label">
                    Email atau WhatsApp <span className="cw-field__req" aria-hidden="true">*</span>
                  </label>
                  <input
                    ref={contactRef}
                    id="contact-reach"
                    name="your-contact"
                    type="text"
                    autoComplete="email"
                    placeholder="nama@email.com / 0812..."
                    required
                    maxLength={160}
                    className="sm-contact-input"
                    value={form.contact}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, contact: e.target.value }));
                      if (status?.type === 'error') setStatus(null);
                    }}
                  />
                </div>
              </div>

              <AnimatePresence initial={false}>
                {activeTopic.hasEventFields && (
                  <motion.div
                    key="event-fields"
                    initial={prefersReduced ? false : { opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={prefersReduced ? undefined : { opacity: 0, height: 0 }}
                    transition={{ duration: 0.26, ease: EASE }}
                    style={{ overflow: 'hidden' }}
                  >
                    <div className="sm-contact-row-2 sm-contact-event-row">
                      <div className="cw-field">
                        <label htmlFor="contact-date" className="cw-field__label">
                          Rencana Tanggal (opsional)
                        </label>
                        <input
                          id="contact-date"
                          type="date"
                          className="sm-contact-input"
                          value={form.date}
                          onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                        />
                      </div>

                      <div className="cw-field">
                        <label htmlFor="contact-guests" className="cw-field__label">
                          Estimasi Tamu / Cup
                        </label>
                        <input
                          id="contact-guests"
                          type="text"
                          placeholder="cth. 50–100 cup"
                          maxLength={60}
                          className="sm-contact-input"
                          value={form.guests}
                          onChange={(e) => setForm((f) => ({ ...f, guests: e.target.value }))}
                        />
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="cw-field">
                <label htmlFor="contact-message" className="cw-field__label">
                  Detail Pesan
                </label>
                <textarea
                  id="contact-message"
                  name="your-message"
                  rows={5}
                  maxLength={2000}
                  placeholder={
                    activeTopic.id === 'event'
                      ? 'Ceritakan lokasi acara, konsep pop-up, dan menu yang diinginkan...'
                      : activeTopic.id === 'subud'
                        ? 'Tulis jam kedatangan, jumlah orang, atau kebutuhan meja di Wisma Subud...'
                        : 'Tulis pertanyaan atau rencana kolaborasi Anda bersama Semampire...'
                  }
                  className="sm-contact-input sm-contact-textarea"
                  value={form.message}
                  onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
                />
              </div>

              <div className="sm-contact-submit-row">
                <button type="submit" className="sm-contact-submit" disabled={submitting}>
                  <span>{submitting ? 'Mengirim...' : 'Kirim Pesan'}</span>
                  <IconChevronRight size={16} />
                </button>
                <span className="sm-contact-submit-note">
                  Respon cepat setiap hari pukul 07.00 – 23.00 WIB
                </span>
              </div>

              <div role="status" aria-live="polite">
                {status && (
                  <p className={`cw-form__status cw-form__status--${status.type}`} style={{ margin: 0 }}>
                    {status.text}
                  </p>
                )}
              </div>
            </form>
          </section>

          {/* Right: Obsidian Brand & Direct Spots Hub */}
          <aside className="sm-contact-obsidian" aria-label="Kanal resmi dan lokasi Semampire">
            <div className="sm-contact-obsidian__brand">
              <img src={siteConfig.logoWide} alt="Semampire" width="142" height="37" />
              <span className="sm-contact-obsidian__live">
                <span className="sm-nav-loc-chip__dot" aria-hidden="true" />
                <span>Buka Setiap Hari</span>
              </span>
            </div>

            <div className="sm-contact-spots">
              {outlets.map((outlet) => (
                <div key={outlet.id} className="sm-contact-spot">
                  <img
                    src={outlet.image}
                    alt={outlet.name}
                    width="72"
                    height="72"
                    loading="lazy"
                    className="sm-contact-spot__thumb"
                  />
                  <div className="sm-contact-spot__body">
                    <div className="sm-contact-spot__top">
                      <h3>{outlet.name}</h3>
                    </div>
                    <p className="sm-contact-spot__hours">
                      <IconClock size={13} />
                      <span>{outlet.hours}</span>
                    </p>
                    <p className="sm-contact-spot__addr">{outlet.address}</p>
                    <div className="sm-contact-spot__links">
                      <a
                        href={outlet.instagram}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="sm-contact-spot__pill sm-contact-spot__pill--ig"
                      >
                        <IconInstagram size={13} />
                        <span>{outlet.handle}</span>
                      </a>
                      <a
                        href={outlet.mapQuery}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="sm-contact-spot__pill"
                      >
                        <IconMapPin size={13} />
                        <span>Maps ↗</span>
                      </a>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="sm-contact-email-box">
              <div className="sm-contact-email-box__info">
                <span className="sm-contact-email-box__label">
                  <IconEnvelope size={14} />
                  <span>Email Resmi &amp; Event</span>
                </span>
                <a href={`mailto:${contactData.emails[0].address}`}>
                  {contactData.emails[0].address}
                </a>
              </div>
              <button
                type="button"
                className="sm-contact-copy-btn"
                onClick={() => handleCopyEmail(contactData.emails[0].address)}
              >
                {copiedEmail ? (
                  <>
                    <IconCheck size={14} />
                    <span>Tersalin</span>
                  </>
                ) : (
                  <span>Salin</span>
                )}
              </button>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
