import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, NavLink, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useReducedMotion } from 'motion/react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronDown, Film, Play, RectangleHorizontal, RectangleVertical, Sparkles } from 'lucide-react';
import Brand from '../../components/Brand.jsx';
import { EXAMPLES, FALLBACK_STYLES, FALLBACK_FORMATS, PROMPT_MAX, styleTile } from '../../components/formOptions.js';
import BlurText from '../../components/bits/BlurText.jsx';
import ShinyText from '../../components/bits/ShinyText.jsx';
import TiltedCard from '../../components/bits/TiltedCard.jsx';
import { Button } from '../../components/ui/button.jsx';
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription } from '../../components/ui/dialog.jsx';
import '@fontsource-variable/fraunces/wght-italic.css';
import '@fontsource/anton/latin-400.css';
import './home.css';
import Plans from './Plans.jsx';

const designs = [
  { slug: 'poster', label: 'Poster', Page: Poster },
  { slug: 'studio', label: 'Studio', Page: Studio },
  { slug: 'contact', label: 'Contact Sheet', Page: ContactSheet },
];
const scenes = [
  { title: 'The Last Orbit', art: 'first-light' },
  { title: 'The Signal', art: 'signal-wide' },
  { title: 'Liftoff', art: 'launch-wide' },
];
const styles = Object.fromEntries(FALLBACK_STYLES.map(style => [style.key, style]));
const number = i => String(i + 1).padStart(2, '0');

/**
 * The public homepage.
 *
 * `landing` is the production page at "/": always the Poster design, with
 * no design switcher. Without it this is a preview at /home/:concept, which
 * keeps the A/B/C comparison controls.
 */
export default function Home({ user, landing = false }) {
  const params = useParams();
  const concept = landing ? 'poster' : params.concept;
  const navigate = useNavigate();
  const [draft, setDraft] = useState({ prompt: '', format: '9:16', style: 'realistic' });
  const [selected, setSelected] = useState(1);
  const design = designs.find(d => d.slug === concept);
  const { hash, key } = useLocation();
  const reduced = useReducedMotion();
  const arriving = useRef(true);

  // Where the page sits. The landing page honours #plans and #top: jump
  // there on arrival (a direct visit to /#plans), glide there on a later
  // click unless the visitor asked for reduced motion. `key` changes on
  // every navigation, so clicking the same anchor twice still scrolls.
  // Everything else starts at the top, as before.
  useEffect(() => {
    const first = arriving.current;
    arriving.current = false;
    const target = landing && ['#plans', '#top'].includes(hash) ? document.getElementById(hash.slice(1)) : null;
    if (!target) {
      window.scrollTo(0, 0);
      return;
    }
    target.scrollIntoView({ behavior: first || reduced ? 'auto' : 'smooth', block: 'start' });
    target.focus({ preventScroll: true });
  }, [design, landing, hash, key, reduced]);

  useEffect(() => {
    const original = document.title;
    document.title = landing
      ? 'ReelMind — Turn one line into a short film'
      : 'ReelMind — ' + (design?.label || 'Home');
    return () => { document.title = original; };
  }, [design, landing]);
  if (!design) return <Navigate replace to="/home/poster" />;

  const isDemo = draft.prompt === EXAMPLES[0].apply.prompt && draft.style === 'realistic';
  const studioDraft = isDemo ? { ...draft, targetSeconds: 15 } : draft;
  const preset = concept === 'studio' ? studioDraft : concept === 'contact' ? { style: sheet[selected].key } : undefined;
  const from = { pathname: '/create', state: { preset } };

  function start() {
    if (user) navigate(from.pathname, { state: from.state });
    else navigate('/login', { state: { signup: true, from } });
  }

  const hero = (
    <>
      <header className="rm-header">
        <Brand size={34} />
        {!landing && (
          <nav aria-label="Homepage designs">
            {designs.map(({ slug, label }, index) => (
              <NavLink key={slug} to={'/home/' + slug} aria-label={label} title={label}>
                <span>{String.fromCharCode(65 + index)}</span><b>{label}</b>
              </NavLink>
            ))}
          </nav>
        )}
        <div className="rm-access">
          {landing && <Button variant="ghost" asChild><Link to="/#plans">Plans</Link></Button>}
          {!user && <Button variant="ghost" asChild><Link to="/login" state={{ from }}>Sign in</Link></Button>}
          <Button variant="outline" onClick={start}>
            {user ? 'Open studio' : 'Get started'} <ArrowUpRight size={16} />
          </Button>
        </div>
      </header>
      <design.Page start={start} draft={draft} setDraft={setDraft} selected={selected} setSelected={setSelected} />
    </>
  );

  return (
    <div className={'rm-home rm-' + concept + (landing ? ' rm-landing' : '')}>
      {landing ? (
        <>
          {/* The hero is its own box so the scene art, which is absolutely
              positioned, fills one screen and stops above the plans. */}
          <div className="rm-hero" id="top" tabIndex={-1}>{hero}</div>
          <Plans user={user} start={start} />
        </>
      ) : hero}
    </div>
  );
}

function WatchFilm({ children }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="lg" className="rm-watch">
          <span><Play fill="currentColor" size={14} /></span>{children}
        </Button>
      </DialogTrigger>
      <DialogContent className="rm-player">
        <DialogTitle className="sr-only">The Last Orbit</DialogTitle>
        <DialogDescription className="sr-only">A narrated sample created with ReelMind in the Realistic style.</DialogDescription>
        <video autoPlay playsInline controls poster="/art/orbit.webp" src="/samples/orbit.mp4" />
      </DialogContent>
    </Dialog>
  );
}

function Poster({ start }) {
  const [index, setIndex] = useState(0);
  const reduced = useReducedMotion();
  const step = delta => setIndex(i => (i + delta + scenes.length) % scenes.length);
  return (
    <main className="rm-cinema">
      {scenes.map(({ art }, i) => (
        <img className={'rm-scene' + (i === index ? ' is-active' : '')} alt="" key={art}
          src={'/art/' + art + '.webp'} fetchPriority={i ? 'low' : 'high'} />
      ))}
      <div className="rm-copy">
        <div className="rm-mono rm-tag">AI video studio</div>
        <h1>{reduced ? 'One line in.' : <BlurText text="One line in." delay={55} stepDuration={0.24} direction="bottom" distance={14} />}
          <em>A film out.</em>
        </h1>
        <p>Turn a single prompt into a short film with scenes, narration, and subtitles.</p>
        <div className="rm-actions">
          <Button size="lg" onClick={start}>Start creating <ArrowUpRight size={20} /></Button>
          <WatchFilm>Watch film</WatchFilm>
        </div>
      </div>
      <section className="rm-reel" aria-label="Film stills">
        <div className="rm-thumbs">
          {scenes.map(({ art, title }, i) => (
            <button key={art} aria-pressed={index === i} onClick={() => setIndex(i)} aria-label={'Show ' + title}>
              <img alt="" src={'/art/' + art + '.webp'} />
            </button>
          ))}
        </div>
        <div className="rm-still" aria-live="polite">
          <span className="rm-mono">Scene {number(index)} / 03</span>
          <strong>{scenes[index].title}</strong>
        </div>
        <div className="rm-line" />
        <div className="rm-arrows">
          <Button size="icon" variant="outline" aria-label="Previous scene" onClick={() => step(-1)}><ArrowLeft /></Button>
          <Button size="icon" variant="outline" aria-label="Next scene" onClick={() => step(1)}><ArrowRight /></Button>
        </div>
      </section>
    </main>
  );
}

function Studio({ start, draft, setDraft }) {
  const reduced = useReducedMotion();
  const update = patch => setDraft(prev => ({ ...prev, ...patch }));
  return (
    <main className="rm-workbench">
      <div className="rm-stickers">
        {['anime', 'storybook', 'render3d', 'cartoon'].map(key => (
          <div className="rm-sticker" key={key} data-selected={draft.style === key}>
            <TiltedCard imageSrc={styleTile(key)} altText="" captionText={'Select ' + styles[key].label}
              containerHeight="100%" containerWidth="100%" imageHeight="100%" imageWidth="100%"
              radius={16} rotateAmplitude={9} shadow={0.2} gyroscope={false} showTooltip={false}
              intro={false} onClick={() => update({ style: key })} />
          </div>
        ))}
      </div>
      <div className="rm-center">
        <h1>Your idea,<br />
          {reduced ? <span>in motion.</span> : <ShinyText text="in motion." color="#673fe5" shineColor="#b991ff" speed={2} delay={3} />}
        </h1>
        <p>Describe a story. ReelMind brings it to life with visuals and voice.</p>
        <form className="rm-prompt" onSubmit={event => {
          event.preventDefault();
          start();
        }}>
          <textarea rows={2} maxLength={PROMPT_MAX} aria-label="Video idea" placeholder="What’s your video about?"
            value={draft.prompt} onChange={e => update({ prompt: e.target.value })} />
          <div className="rm-tools">
            <label><img src={styleTile(draft.style)} alt="" />{styles[draft.style].label}<ChevronDown size={14} />
              <select aria-label="Visual style" value={draft.style} onChange={e => update({ style: e.target.value })}>
                {FALLBACK_STYLES.map(({ label, key }) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label>
              {draft.format === '9:16' ? <RectangleVertical size={18} /> : <RectangleHorizontal size={18} />}
              {draft.format}<ChevronDown size={14} />
              <select aria-label="Aspect ratio" value={draft.format} onChange={e => update({ format: e.target.value })}>
                {FALLBACK_FORMATS.map(({ key }) => <option key={key}>{key}</option>)}
              </select>
            </label>
            <Button type="submit" aria-label="Continue to editor"><span>Continue</span> <ArrowRight size={19} /></Button>
          </div>
        </form>
        <div className="rm-examples">
          <span><Sparkles size={15} /> Try</span>
          {EXAMPLES.slice(0, 3).map(({ label, apply }) => (
            <button key={label} onClick={() => update({ prompt: apply.prompt, style: apply.style ?? draft.style, format: apply.format ?? draft.format })}>{label}</button>
          ))}
        </div>
      </div>
      <WatchFilm>Watch a sample</WatchFilm>
    </main>
  );
}

const sheet = ['realistic', 'anime', 'render3d', 'cartoon', 'storybook', 'stickman'].map(key => styles[key]);

function ContactSheet({ start, selected, setSelected }) {
  const current = sheet[selected];
  return (
    <main className="rm-sheet">
      <div className="rm-kicker rm-mono"><span><Film size={16} /> ReelMind / Style index</span><span>01 — 06</span></div>
      <div className="rm-lead">
        <h1>Pick your look<span>.</span></h1>
        <p>Six visual styles. One prompt. <br />Choose a look for your next film.</p>
      </div>
      <section aria-label="Visual styles" className="rm-gallery">
        {sheet.map(({ key, label }, i) => (
          <button key={key} aria-pressed={i === selected} onClick={() => setSelected(i)}>
            <span className="rm-print">
              <img src={styleTile(key)} alt="" />
              {i === selected && <span><Check size={18} strokeWidth={3} /></span>}
            </span>
            <span className="rm-caption"><small className="rm-mono">{number(i)}</small> {label}</span>
          </button>
        ))}
      </section>
      <div className="rm-choice">
        <div aria-live="polite"><span className="rm-mono">Selected style</span><strong>{current.label}</strong> <span>{current.blurb}</span></div>
        <Button size="lg" onClick={start}>Use this style <ArrowUpRight size={21} /></Button>
      </div>
    </main>
  );
}
