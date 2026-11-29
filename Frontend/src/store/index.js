import { configureStore } from '@reduxjs/toolkit';
import authReducer from './slices/authSlice';
import coinsReducer from './slices/coinsSlice';

const store = configureStore({
  reducer: {
    auth:     authReducer,
    coins:    coinsReducer,
  },
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      serializableCheck: false,
    }),
});

export default store;
