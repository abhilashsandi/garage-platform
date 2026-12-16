# The phone app

`apps/mobile` is an Expo (React Native) app that draws the same screens as the website, from the same gateway, as the app `garage-driver`. It starts on `vehicles.mine`.

| Part | Website | Phone |
| --- | --- | --- |
| Screen JSON, checks, actions, state | `@garage/renderer` | The same package |
| Components | `components-web`, Tailwind | `components-native`, React Native styles from the same tokens |
| Team component `VinCard` | `components/web/VinCard.tsx` | `components/native/VinCard.tsx` |
| How it reaches the data | Through the website's `/api/graphql` | Directly at the gateway |

## What it has

- Tabs from the server's menu, and a back stack. Links like `garage://vehicles/detail?id=v1` open a screen.
- Sign-in with made-up people. The token is kept in the phone's secure storage (plain storage in a browser).
- Pull to refresh; a skeleton for slow data; a 12-second limit on each call, then "Try again".
- **Offline:** the last copy of each screen is kept per person and business, shown with "Saved at 09:40 UTC" when there is no signal; cleared on sign-out. An action marked `"offline": true` (asking for service) waits in a queue and is sent once, with the same key, when the signal is back; a refusal is shown, never hidden.
- **Older apps:** open the browser version with `?renderer=1.0.0` to be served what an older app gets.
- Screen readers: messages are announced; groups and buttons are named.

## Run it

| Command (in `apps/mobile`) | Runs it in |
| --- | --- |
| In Docker: <http://127.0.0.1:5250> | The browser, for a quick look and the automated tests |
| `npm run web:local` | The browser, from Expo |
| `npm run ios:local` / `android:local` | The simulator or emulator, on this computer only, so a VPN does not matter |
| `npm run ios:offline` / `android:offline` | The same, without calling Expo's servers |
| `npm run ios:native` / `android:native` | A build of its own, when the VPN blocks Expo Go |
| `npm start` | A real phone on the same network. The gateway and sign-in service listen on `127.0.0.1` only, so a phone cannot reach them as shipped: publish those two ports on `0.0.0.0` in a compose override first, and set the two `EXPO_PUBLIC_…` addresses to this computer's network address. Not tried |

Docker cannot run the simulator or the emulator. They use the stack in Docker. The Android emulator reaches this computer at `10.0.2.2`; set `EXPO_PUBLIC_GATEWAY_URL` and `EXPO_PUBLIC_IDENTITY_URL` for a real phone (this computer's address on the network). On a VPN, a simulator or emulator is the way.

**Not tried:** the iOS simulator and the Android emulator, and a real phone. The app type-checks, builds for the browser, and was driven in a browser. Run `npm run ios:local` on the Mac and tell the platform team what you see.
