import { FriendPage } from './pages/FriendPage';
import { useRoute } from './router';
import { HomePage } from './pages/HomePage';
import { GamesPage } from './pages/GamesPage';
import { NewGamePage } from './pages/NewGamePage';
import { GamePage } from './pages/GamePage';
import { ReviewPage } from './pages/ReviewPage';
import { ProgressPage } from './pages/ProgressPage';
import { MorePage } from './pages/MorePage';
import { BinPage } from './pages/BinPage';
import { BenchmarkPage } from './pages/BenchmarkPage';
import { AboutPage } from './pages/AboutPage';
import { CameraPage } from './pages/CameraPage';
import { RecordCameraPage } from './pages/RecordCameraPage';
import { BotPickerPage } from './pages/BotPickerPage';
import { LabelVideoPage } from './pages/LabelVideoPage';

function pageFor(route: string) {
  const [, section, id, extra] = route.split('/');
  switch (section) {
    case 'friend':
      return <FriendPage key={id || 'setup'} id={id} />;
    case 'games':
      return <GamesPage />;
    case 'new':
      return <NewGamePage />;
    case 'bots':
      return <BotPickerPage />;
    case 'game':
      return id ? <GamePage key={id} id={id} /> : <GamesPage />;
    case 'review':
      return id ? <ReviewPage key={id} id={id} startPly={extra ? Number(extra) : undefined} /> : <GamesPage />;
    case 'progress':
      return <ProgressPage />;
    case 'more':
      return <MorePage />;
    case 'bin':
      return <BinPage />;
    case 'benchmark':
      return <BenchmarkPage />;
    case 'camera':
      return <CameraPage />;
    case 'label':
      return <LabelVideoPage />;
    case 'record':
      return id ? <RecordCameraPage key={id} id={id} /> : <GamesPage />;
    case 'about':
      return <AboutPage />;
    default:
      return <HomePage />;
  }
}

export function App() {
  const route = useRoute();
  return <div class="app">{pageFor(route)}</div>;
}
