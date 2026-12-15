import { useRoute } from './router';
import { HomePage } from './pages/HomePage';
import { GamePage } from './pages/GamePage';
import { ReviewPage } from './pages/ReviewPage';
import { BinPage } from './pages/BinPage';
import { BenchmarkPage } from './pages/BenchmarkPage';
import { AboutPage } from './pages/AboutPage';

function pageFor(route: string) {
  const [, section, id] = route.split('/');
  switch (section) {
    case 'game':
      return id ? <GamePage key={id} id={id} /> : <HomePage />;
    case 'review':
      return id ? <ReviewPage key={id} id={id} /> : <HomePage />;
    case 'bin':
      return <BinPage />;
    case 'benchmark':
      return <BenchmarkPage />;
    case 'about':
      return <AboutPage />;
    default:
      return <HomePage />;
  }
}

export function App() {
  const route = useRoute();
  return (
    <div class="app">
      <header class="topbar">
        <a href="#/" class="brand">
          Chess Coach
        </a>
        <nav>
          <a href="#/">Games</a>
          <a href="#/benchmark">Speed</a>
          <a href="#/about">About</a>
        </nav>
      </header>
      <main>{pageFor(route)}</main>
    </div>
  );
}
