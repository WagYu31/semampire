import { useState } from 'react';
import { IconMinus, IconPlus } from '../components/Icons';
import { usePageTitle } from '../components/Layout';
import { PageHeader } from '../components/PageHeader';
import { faqSections } from '../data/faq';

export function FaqPage() {
  usePageTitle('FAQ');
  const [openKey, setOpenKey] = useState('0-0');

  return (
    <>
      <PageHeader
        title="FAQ"
        breadcrumbs={[
          { label: 'Home', to: '/' },
          { label: 'FAQ' },
        ]}
      />

      <div className="cw-container">
        <div className="cw-faq-grid">
          {faqSections.map((sec, sIdx) => (
            <section key={sec.title} aria-labelledby={`faq-sec-${sIdx}`}>
              <h2 id={`faq-sec-${sIdx}`} className="cw-contact-heading">
                {sec.title}
              </h2>
              <div>
                {sec.items.map((item, iIdx) => {
                  const key = `${sIdx}-${iIdx}`;
                  const isOpen = openKey === key;
                  return (
                    <div key={key} className="cw-accordion__item">
                      <button
                        type="button"
                        className="cw-accordion__trigger"
                        aria-expanded={isOpen}
                        aria-controls={`faq-panel-${key}`}
                        onClick={() => setOpenKey(isOpen ? '' : key)}
                      >
                        <span>{item.question}</span>
                        {isOpen ? <IconMinus size={16} /> : <IconPlus size={16} />}
                      </button>
                      <div
                        id={`faq-panel-${key}`}
                        className="cw-accordion__panel"
                        hidden={!isOpen}
                      >
                        <p style={{ margin: 0 }}>{item.answer}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
