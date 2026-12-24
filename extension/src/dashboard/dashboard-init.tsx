import { render } from 'preact';
import { Dashboard } from './Dashboard';
import { applyTheme, watchSystemTheme } from '../shared/theme-mode';

applyTheme();
render(<Dashboard />, document.getElementById('app')!);
watchSystemTheme();
