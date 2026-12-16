import { Link } from 'react-router-dom';
import { ArrowUp, ArrowUpRight, Captions, ChevronDown, Clapperboard, Download, Mic, Ratio, Sparkles } from 'lucide-react';
import { Button } from '../../components/ui/button.jsx';
import { Dialog, DialogTrigger, DialogTitle, DialogDescription, DialogContent } from '../../components/ui/dialog.jsx';
import { PLAN_LIMITS } from '../../components/planLimits.js';
import './plans.css';

// Display prices only: nothing here takes a payment. An admin grants Premium.
const TRIAL_PRICE = '$0';
const PREMIUM_PRICE = '$9.99';

function PremiumAccess({ user, start }) {
  if (user?.role === 'premium') {
    return <Button onClick={start}>Go to studio <ArrowUpRight size={17} /></Button>;
  }
  if (user?.role === 'admin') {
    return <Button asChild><Link to="/admin/accounts">Manage accounts <ArrowUpRight size={17} /></Link></Button>;
  }

  const used = user?.videosUsed ?? PLAN_LIMITS.standard;
  const remaining = Math.max(0, PLAN_LIMITS.premium - used);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">How to get Premium <ArrowUpRight size={17} /></Button>
      </DialogTrigger>
      <DialogContent className="rm-upgrade rm-home rm-poster">
        <Sparkles size={26} color="var(--accent)" aria-hidden="true" />
        <DialogTitle>Getting Premium</DialogTitle>
        <DialogDescription>
          {!user && 'Create a free account first. '}Ask your ReelMind administrator to switch your account to Premium.
          Give them the email address you use to sign in.
        </DialogDescription>
        <p>Premium costs {PREMIUM_PRICE} as a one-time upgrade.</p>
        <p>Once they make the change, refresh the studio to see your new balance.</p>
        <p className="rm-calculation">
          {user
            ? 'With ' + used + ' credits used, you’d have ' + remaining + ' of ' + PLAN_LIMITS.premium + ' left.'
            : 'For example, if you use all ' + used + ' trial credits, you’ll have ' + remaining + ' of ' + PLAN_LIMITS.premium + ' left after upgrading.'}
        </p>
        <Button onClick={start}>{user ? 'Go to studio' : 'Create free account'} <ArrowUpRight size={17} /></Button>
      </DialogContent>
    </Dialog>
  );
}

function Balance({ user, role }) {
  if (user?.role !== role) return null;
  const left = Math.max(0, user.videoLimit - user.videosUsed);
  return <p className="rm-balance">Current plan · {left} of {user.videoLimit} credits left</p>;
}

export default function Plans({ user, start }) {
  return (
    <section id="plans" className="rm-plans" tabIndex={-1} aria-labelledby="plans-title">
      <div className="rm-plan-inner">
        <div className="rm-plan-head">
          <h2 id="plans-title">One studio. <em>Two plans.</em></h2>
          <Link to="/#top">Back to top <ArrowUp size={16} /></Link>
        </div>
        <p className="rm-plan-intro">Both plans include every creative tool. Each new video uses one credit.</p>
        <div className="rm-plan-pair">
          <article className="rm-plan-card rm-trial">
            <h3><Clapperboard aria-hidden="true" /> Free Trial</h3>
            <div className="rm-price"><strong>{TRIAL_PRICE}</strong></div>
            <div className="rm-allowance">{PLAN_LIMITS.standard} video credits</div>
            <p>Sign up for a Standard account. No credit card required.</p>
            <Balance user={user} role="standard" />
            {!user && <Button onClick={start}>Start free trial <ArrowUpRight size={17} /></Button>}
            {user?.role === 'standard' && <Button onClick={start}>Go to studio <ArrowUpRight size={17} /></Button>}
          </article>
          <article className="rm-plan-card rm-premium">
            <h3><Sparkles aria-hidden="true" /> Premium</h3>
            <div className="rm-price"><strong>{PREMIUM_PRICE}</strong> <span>one-time</span></div>
            <div className="rm-allowance">{PLAN_LIMITS.premium} video credits</div>
            <p>An admin raises your limit to {PLAN_LIMITS.premium} total. Credits you’ve used still count.</p>
            <Balance user={user} role="premium" />
            <PremiumAccess user={user} start={start} />
          </article>
        </div>
        <ul className="rm-plan-features" aria-label="Included in both plans">
          <li><Clapperboard /> Six visual styles</li>
          <li><Mic /> English or French narration</li>
          <li><Captions /> Subtitles</li>
          <li><Ratio /> Portrait or landscape</li>
          <li><Download /> MP4 downloads</li>
        </ul>
        <details className="rm-credit-help">
          <summary>How do video credits work? <ChevronDown size={18} /></summary>
          <p>ReelMind uses one credit when you queue a new video. Stopping a render returns the credit.
            Retrying a failed video uses the original credit. Deleting a video doesn’t restore it.
            Credits don’t reset each month.</p>
        </details>
      </div>
    </section>
  );
}
