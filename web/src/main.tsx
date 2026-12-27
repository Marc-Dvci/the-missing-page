import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import './style.css';
import { ArchiveScreen } from './archive.tsx';
import { CaseScreen } from './case.tsx';
import { CheckScreen } from './check.tsx';
import { MemoryScreen } from './memory.tsx';

const SCREENS = ['ruth', 'daniel', 'check', 'archive', 'memory'] as const;
type Screen = (typeof SCREENS)[number];

const LABEL: Record<Screen, string> = {
  ruth: 'Ruth’s appeal',
  daniel: 'Daniel’s appeal',
  check: 'Check any denial',
  archive: '42,749 decisions',
  memory: 'How the memory learns',
};

const parts = (): string[] => location.hash.replace(/^#\//, '').split('/');
const fromAddress = (): Screen => SCREENS.find((screen) => screen === parts()[0]) ?? 'ruth';
/** "#/check/ruth" opens the live check with Ruth's file. */
const caseFromAddress = (): string | null => ['ruth', 'daniel'].find((id) => id === parts()[1]) ?? null;

function Mark() {
  return (
    <svg viewBox="0 0 34 30" aria-hidden="true">
      <rect x="1" y="3" width="14" height="24" fill="#14171c" />
      <rect
        x="19.5"
        y="4.5"
        width="12"
        height="21"
        fill="#ffe34d"
        stroke="#14171c"
        stroke-width="2"
        stroke-dasharray="3.4 2.4"
      />
    </svg>
  );
}

function App() {
  const [screen, setScreen] = useState<Screen>(fromAddress);
  const [file, setFile] = useState(caseFromAddress);
  useEffect(() => {
    const read = () => {
      setScreen(fromAddress());
      setFile(caseFromAddress());
    };
    const follow = () => {
      read();
      window.scrollTo(0, 0);
    };
    // The address may have changed between the first drawing and this line.
    read();
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);
  const go = (target: Screen) => {
    location.hash = `/${target}`;
  };
  const item = (target: Screen) => (
    <button type="button" aria-current={screen === target ? 'page' : undefined} onClick={() => go(target)}>
      {LABEL[target]}
    </button>
  );
  return (
    <div class="shell">
      <nav class="menu" aria-label="Main">
        <a class="brand" href="#/ruth">
          <Mark />
          The Missing Page
        </a>
        <span class="purpose">Finds the one document your health insurance appeal is missing.</span>
        <span class="group">Two patients</span>
        {item('ruth')}
        {item('daniel')}
        <span class="group">Yours</span>
        {item('check')}
        <span class="group">The memory</span>
        {item('archive')}
        {item('memory')}
      </nav>
      <main>
        {screen === 'ruth' && (
          <CaseScreen id="ruth" next={{ label: 'See what it changes for Daniel', go: () => go('daniel') }} />
        )}
        {screen === 'daniel' && <CaseScreen id="daniel" next={null} />}
        {screen === 'check' && <CheckScreen key={file} file={file} />}
        {screen === 'archive' && <ArchiveScreen />}
        {screen === 'memory' && <MemoryScreen />}
      </main>
    </div>
  );
}

const root = document.getElementById('app');
if (root) render(<App />, root);
