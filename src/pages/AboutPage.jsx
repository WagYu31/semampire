import { IconHandshake, IconMedal, IconUsers } from '../components/Icons';
import { useLightbox, usePageTitle } from '../components/Layout';
import { PageHeader } from '../components/PageHeader';
import { aboutData } from '../data/site';

function ParagraphRuns({ runs }) {
  return runs.map((r, i) => (r.bold ? <strong key={i}>{r.text}</strong> : <span key={i}>{r.text}</span>));
}

export function AboutPage() {
  usePageTitle('About Us');
  const { openLightbox } = useLightbox();

  return (
    <>
      <PageHeader
        title="About Us"
        breadcrumbs={[
          { label: 'Home', to: '/' },
          { label: 'About Us' },
        ]}
      />

      <div className="cw-container">
        {/* Intro + Vision & Mission Split Card */}
        <section className="cw-about-grid" aria-label="Profil dan Filosofi Semampire">
          <div className="cw-about-intro">
            <h2 className="cw-about-intro__halo">{aboutData.introHeading}</h2>
            <h3 className="cw-about-intro__sub">{aboutData.introSubheading}</h3>
            {aboutData.introParagraphs.map((runs, idx) => (
              <p key={idx} className="cw-about-intro__p">
                <ParagraphRuns runs={runs} />
              </p>
            ))}
          </div>

          <div className="cw-about-vm">
            <div>
              <p className="cw-about-vm__watermark cw-about-vm__watermark--right" aria-hidden="true">
                {aboutData.visionTitle}
              </p>
              <h2 className="cw-about-vm__title">{aboutData.visionTitle}</h2>
              <div className="cw-about-iconbox">
                <span className="cw-about-iconbox__icon">
                  <IconMedal size={38} />
                </span>
                <p className="cw-about-iconbox__text">{aboutData.visionText}</p>
              </div>
            </div>

            <div>
              <p className="cw-about-vm__watermark" aria-hidden="true">
                {aboutData.missionTitle}
              </p>
              <h2 className="cw-about-vm__title cw-about-vm__title--right">{aboutData.missionTitle}</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                {aboutData.missions.map((m) => (
                  <div key={m.text} className="cw-about-iconbox cw-about-iconbox--reverse">
                    <span className="cw-about-iconbox__icon">
                      {m.icon === 'users' ? <IconUsers size={38} /> : <IconHandshake size={38} />}
                    </span>
                    <p className="cw-about-iconbox__text">{m.text}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* CW UNTUKMU Banner */}
        <section
          className="cw-about-banner"
          style={{ backgroundImage: `url(${aboutData.banner.bgImage})` }}
          aria-label="CW Untukmu"
        >
          <h2 className="cw-about-banner__title">
            {aboutData.banner.line1}
            <br />
            {aboutData.banner.line2}
          </h2>
          <p className="cw-about-banner__tag">{aboutData.banner.hashtag}</p>
        </section>

        {/* Halal MUI Section */}
        <section className="cw-about-halal" aria-labelledby="about-halal-heading">
          <div className="cw-about-halal__media">
            <img
              src={aboutData.halal.image}
              alt={aboutData.halal.imageAlt}
              loading="lazy"
              decoding="async"
              className="cw-about-halal__img"
              style={{ cursor: 'zoom-in' }}
              onClick={() =>
                openLightbox([{ src: aboutData.halal.image, alt: aboutData.halal.imageAlt }], 0)
              }
            />
          </div>
          <div className="cw-about-halal__content">
            <h2 id="about-halal-heading" className="cw-about-halal__heading">
              {aboutData.halal.heading}
            </h2>
            <h3 className="cw-about-halal__sub">{aboutData.halal.subheading}</h3>
            {aboutData.halal.paragraphs.map((runs, idx) => (
              <p key={idx} className="cw-about-intro__p">
                <ParagraphRuns runs={runs} />
              </p>
            ))}
            <p className="cw-about-halal__watermark" aria-hidden="true">
              {aboutData.halal.watermark}
            </p>
          </div>
        </section>
      </div>
    </>
  );
}
