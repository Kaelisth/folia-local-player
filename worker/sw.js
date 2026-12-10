import { clientsClaim } from 'workbox-core'
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  matchPrecache,
  precacheAndRoute,
} from 'workbox-precaching'
import { createPartialResponse } from 'workbox-range-requests'
import { NavigationRoute, registerRoute } from 'workbox-routing'

self.skipWaiting()
clientsClaim()
cleanupOutdatedCaches()

// The audio element seeks using byte ranges. Slice the cached complete file
// before the general precache route returns it as a 200 response.
registerRoute(
  ({ request, url }) =>
    request.headers.has('range') &&
    url.origin === self.location.origin &&
    url.pathname.startsWith('/audio/'),
  async ({ request }) => {
    const response = await matchPrecache(request.url)
    return response ? createPartialResponse(request, response) : fetch(request)
  },
)
precacheAndRoute(self.__WB_MANIFEST)
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/download(?:\/|$)/],
  }),
)
