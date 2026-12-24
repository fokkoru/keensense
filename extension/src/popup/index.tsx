import { render } from 'preact';
import { App } from './App';
import { applyTheme, watchSystemTheme } from '../shared/theme-mode';

applyTheme();
render(<App />, document.getElementById('app')!);
watchSystemTheme();
