import { render } from 'preact';
import { App } from './App';
import { applySystemTheme, watchSystemTheme } from '../shared/theme-mode';

applySystemTheme();
render(<App />, document.getElementById('app')!);
watchSystemTheme();
