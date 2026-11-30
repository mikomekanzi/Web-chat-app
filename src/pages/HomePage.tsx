import {
  ArrowUpRight,
  Braces,
  CircleCheck,
  Database,
  LockKeyhole,
  MessageCircle,
  Route,
  Sparkles,
} from 'lucide-react'
import { supabaseConfigError } from '../lib/supabase'

const foundations = [
  {
    icon: Braces,
    title: 'A modern foundation',
    description: 'React, TypeScript, Vite, and Tailwind are ready for the application to grow.',
  },
  {
    icon: Route,
    title: 'Room to navigate',
    description: 'Client-side routing is in place for the screens we will build in later phases.',
  },
  {
    icon: LockKeyhole,
    title: 'Security by design',
    description: 'Only a public Supabase key belongs in the browser. Data policies come next.',
  },
]

export function HomePage() {
  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark"><MessageCircle size={20} aria-hidden="true" /></span>
          <span>Messaging app <span className="brand-light">/ foundation</span></span>
        </div>
        <span className="phase-label"><span className="phase-dot" /> Phase 01</span>
      </header>

      <main>
        <section className="hero">
          <div className="eyebrow"><Sparkles size={14} aria-hidden="true" /> THE BEGINNING OF SOMETHING GOOD</div>
          <h1>Better conversations<br /><span>start here.</span></h1>
          <p className="hero-copy">
            The groundwork is ready for a thoughtful, secure messaging experience.
            We&apos;re building it one step at a time.
          </p>
          <div className="hero-footnote"><span className="status-dot" /> Foundation in place <span className="separator">/</span> More to come</div>
          <div className="hero-orbit orbit-one" aria-hidden="true" />
          <div className="hero-orbit orbit-two" aria-hidden="true" />
          <div className="hero-icon" aria-hidden="true"><MessageCircle size={54} strokeWidth={1.1} /></div>
        </section>

        <div className="content-grid">
          <section className="overview">
            <div className="section-heading">
              <div><p className="section-kicker">THE FOUNDATION</p><h2>Built to grow with you.</h2></div>
              <span className="section-number">01 / 10</span>
            </div>
            <div className="feature-list">
              {foundations.map(({ icon: Icon, title, description }) => (
                <article className="feature" key={title}>
                  <span className="feature-icon"><Icon size={20} aria-hidden="true" /></span>
                  <div><h3>{title}</h3><p>{description}</p></div>
                  <CircleCheck size={18} className="feature-check" aria-label="Foundation ready" />
                </article>
              ))}
            </div>
          </section>

          <aside className="setup-card" aria-labelledby="setup-title">
            <span className="setup-icon"><Database size={21} aria-hidden="true" /></span>
            <p className="section-kicker">YOUR NEXT STEP</p>
            <h2 id="setup-title">Connect Supabase</h2>
            <p className="setup-copy">
              Add your project URL and public key to connect the app to your own Supabase project.
            </p>
            <div className={`setup-status ${supabaseConfigError ? 'needs-setup' : 'configured'}`} role="status">
              <span className="status-dot" />
              <span>{supabaseConfigError ?? 'Configuration present. Connection has not been tested.'}</span>
            </div>
            <a className="docs-link" href="https://supabase.com/docs/guides/getting-started" target="_blank" rel="noreferrer">
              Supabase setup guide <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </aside>
        </div>
      </main>
      <footer><span>Made for meaningful connection.</span><span>PHASE 01 <span className="footer-divider">/</span> FOUNDATION</span></footer>
    </div>
  )
}
