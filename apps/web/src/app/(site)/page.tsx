import type { Metadata } from 'next';
import Link from 'next/link';
import { NUMBERS } from '../../data/numbers';
import { RELEASES } from '../../lib/site/links';
import { times, whole } from '../../lib/site/format';
import { Cuts } from './_landing/cuts';
import { FieldNotes } from './_landing/field-notes';
import { Hero } from './_landing/hero';
import { HeroStill } from './_landing/hero-still';
import { HowItWorks } from './_landing/how';
import { Measured } from './_landing/measured';
import { Phone } from './_landing/phone';
import { Private } from './_landing/private';
import { RevealOnScroll } from './_landing/reveal';
import { TryIt } from './_landing/try-it';
import { SiteFooter } from './_shell/footer';
import { SiteNav } from './_shell/nav';

export const metadata: Metadata = { alternates: { canonical: '/' } };

const { tasks, sites, methods } = NUMBERS.benchmark;

function Claim() {
  return (
    <div className="claim">
      <h1 id="h" className="rise">
        <span className="ln">Now the</span> <span className="ln">highlight lands.</span>
      </h1>
      <p className="sub rise d1">
        One switch, any website. Switch scanning crawls a page row by row, about a second a step. Say what you want once, and Halfnod starts the scan
        where you are likely to go.
      </p>
      <div className="ctas rise d2">
        <Link className="btn primary" href="/play" prefetch={false}>
          Try it in your browser
        </Link>
        <a className="btn ghost" href={RELEASES}>
          Get the extension
        </a>
      </div>
      <p className="proof rise d3">
        Measured on <b>{tasks}</b> real tasks from <b>{sites}</b> websites it never saw (Mind2Web):{' '}
        <span className="nw">
          <b>{whole(methods.rowcol.mean)}</b> → <b>{whole(methods.spoken.mean)}</b> steps per task,
        </span>{' '}
        <b>{times(methods.spoken.timesFewer)}</b> fewer.
      </p>
    </div>
  );
}

export default function Home() {
  return (
    <>
      <SiteNav over />
      <main id="main">
        <section className="hero" aria-labelledby="h">
          <Hero still={<HeroStill />} claim={<Claim />} />
        </section>
        <HowItWorks />
        <Measured />
        <Cuts />
        <Phone />
        <FieldNotes />
        <TryIt />
        <Private />
      </main>
      <SiteFooter />
      <RevealOnScroll />
    </>
  );
}
