import { render } from 'preact';
import { Dashboard } from './Dashboard';
import { applySystemTheme, watchSystemTheme } from '../shared/theme-mode';

applySystemTheme();
render(<Dashboard />, document.getElementById('app')!);
watchSystemTheme();
