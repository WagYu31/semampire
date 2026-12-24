import { usePageTitle } from '../components/Layout';
import { PageHeader } from '../components/PageHeader';
import { privacyData } from '../data/site';

export function PrivacyPage() {
  usePageTitle(privacyData.title);

  return (
    <>
      <PageHeader
        title={privacyData.title}
        breadcrumbs={[
          { label: 'Home', to: '/' },
          { label: privacyData.title },
        ]}
      />

      <div className="cw-container cw-container--narrow">
        <article className="cw-card cw-rich">
          {privacyData.sections.map((sec) => (
            <section key={sec.heading} style={{ marginBottom: 28 }}>
              <h2 style={{ textAlign: 'center', fontSize: '1.12rem', marginBottom: 14 }}>
                {sec.heading}
              </h2>
              {sec.paragraphs.map((text, idx) => (
                <p key={idx}>{text}</p>
              ))}
            </section>
          ))}
        </article>
      </div>
    </>
  );
}
