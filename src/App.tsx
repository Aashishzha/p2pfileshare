import { useState, useEffect } from 'react';
import Home from './components/Home';
import Sender from './components/Sender';
import Receiver from './components/Receiver';
import { parseShareHash } from './lib/share';

type Page = 'home' | 'send' | 'receive';

export interface SharedLinkData {
  roomCode: string;
}

// Read shared link data from the current URL hash (runs once at startup).
function getInitialState(): { page: Page; shared?: SharedLinkData } {
  const shared = parseShareHash(window.location.hash);
  if (shared) {
    return { page: 'receive', shared };
  }
  return { page: 'home' };
}

export default function App() {
  const initial = getInitialState();
  const [page, setPage] = useState<Page>(initial.page);
  const [shared, setShared] = useState<SharedLinkData | undefined>(initial.shared);

  // If someone pastes/changes a share link while the app is open, react to it.
  useEffect(() => {
    const onHashChange = () => {
      const s = parseShareHash(window.location.hash);
      if (s) {
        setShared(s);
        setPage('receive');
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const clearHash = () => {
    // Remove the hash without reloading or triggering a hashchange loop.
    history.replaceState(null, '', window.location.pathname + window.location.search);
  };

  const goHome = () => {
    clearHash();
    setShared(undefined);
    setPage('home');
  };

  return (
    <>
      {page === 'home' && (
        <Home onSend={() => setPage('send')} onReceive={() => setPage('receive')} />
      )}
      {page === 'send' && <Sender onBack={goHome} />}
      {page === 'receive' && <Receiver onBack={goHome} initialData={shared} />}
    </>
  );
}
