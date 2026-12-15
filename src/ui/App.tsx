import { useRoute } from './router';
import { HomePage } from './pages/HomePage';
import { BenchmarkPage } from './pages/BenchmarkPage';
import { AboutPage } from './pages/AboutPage';

export function App() {
  const route = useRoute();
  let page;
  switch (route) {
    case '/benchmark':
      page = <BenchmarkPage />;
      break;
    case '/about':
      page = <AboutPage />;
      break;
    default:
      page = <HomePage />;
  }
  return (
    <div class="app">
      <header class="topbar">
        <a href="#/" class="brand">Chess Coach</a>
        <nav>
          <a href="#/benchmark">Speed test</a>
          <a href="#/about">About</a>
        </nav>
      </header>
      <main>{page}</main>
    </div>
  );
}
