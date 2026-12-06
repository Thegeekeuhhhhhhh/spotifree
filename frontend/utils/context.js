import { createContext } from 'react';

// Player + playlist actions shared with deeply nested components (TrackItem, Player, menus).
export const AppContext = createContext(null);
