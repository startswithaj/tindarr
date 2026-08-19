<script lang="ts">
  import { S, signIn, listLibraryUsers, signInWithApiKey, forgetLibrary, createRoom, joinRoomWithCode, setName, availableCounts } from '../lib/state.svelte'
  import { isMixedContentBlocked, normalizeServerUrl, type JellyfinUser } from '../lib/jellyfin'
  import { randomAnimalName } from '../lib/game'
  import type { AuthMode, ListSize, MediaKind, TvMode } from '../lib/types'
  import Deco from '../components/Deco.svelte'
  import Avatar from '../components/Avatar.svelte'

  type Step = 'home' | 'signin' | 'pickuser' | 'kind' | 'https'
  let step = $state<Step>('home')
  let backFrom = $state<Step>('signin') // where the https explainer returns to

  // join
  let joinCode = $state('')
  let nameField = $state(S.name)
  // Placeholder is a real example from the animal pool, so skipping the field
  // shows you exactly the kind of name you'd get.
  const namePlaceholder = randomAnimalName()

  // sign-in
  let server = $state(S.library?.serverUrl ?? '')
  let username = $state(S.library?.username ?? '')
  let password = $state('')
  let apiKey = $state('')
  let authMode = $state<AuthMode>(S.library?.authMode ?? 'password')
  // API key only: whose watched list to read
  let users = $state<JellyfinUser[]>([])
  let signinError = $state('')
  let signinBusy = $state(false)
  const mixedContent = $derived(server.trim() !== '' && isMixedContentBlocked(normalizeServerUrl(server)))
  // A link to the API key management page in jellyfin
  const apiKeysUrl = $derived(
    server.trim() === '' ? '' : `${normalizeServerUrl(server)}/web/#/dashboard/keys`,
  )

  // kind + titles size
  let kind = $state<MediaKind>('Movies')
  let tvMode = $state<TvMode>('new')
  let listSize = $state<ListSize>('10')
  let createError = $state('')
  let createBusy = $state(false)

  // How much is actually waiting in the library, shown on the two choice tiles.
  let counts = $state<{ movies: number | null; tv: number | null }>({ movies: null, tv: null })

  async function loadCounts() {
    counts = { movies: null, tv: null }
    const got = await availableCounts()
    counts = got
  }


  // #join=CODE deep link: prefill and auto-join (skip home)
  function checkJoinHash() {
    const m = location.hash.match(/#join=([A-Za-z0-9]{4})/)
    if (m && S.screen === 'home' && !S.code) {
      joinCode = m[1].toUpperCase()
      history.replaceState(null, '', location.pathname + location.search)
      doJoin()
    }
  }
  $effect(() => {
    checkJoinHash()
  })

  // Host "Start new" from the resume banner: open straight on the connect
  // step (one-shot — consume the flag so later visits start at home).
  $effect(() => {
    if (S.homeEntry === 'signin') {
      step = 'signin'
      S.homeEntry = 'home'
    }
  })

  function commitName() {
    setName(nameField)
  }

  function doJoin() {
    commitName()
    joinRoomWithCode(joinCode)
  }

  async function doSignIn() {
    signinError = ''
    if (mixedContent) {
      backFrom = 'signin'
      step = 'https'
      return
    }
    if (authMode === 'password' && !password) {
      // an empty password would just bounce off the server as "rejected"
      signinError = 'Enter your password'
      return
    }
    if (authMode === 'apikey' && !apiKey.trim()) {
      signinError = 'Enter your API key'
      return
    }
    signinBusy = true
    try {
      if (authMode === 'apikey') {
        // the key is server-wide, so picking a user is its own step
        users = await listLibraryUsers(server, apiKey)
        step = 'pickuser'
      } else {
        await signIn(server, username, password)
        step = 'kind'
        void loadCounts()
      }
    } catch (e) {
      signinError = e instanceof Error ? e.message : 'Could not reach that server.'
    } finally {
      signinBusy = false
    }
  }

  function pickUser(user: JellyfinUser) {
    signInWithApiKey(server, apiKey, user)
    step = 'kind'
    void loadCounts()
  }

  async function doCreate() {
    createError = ''
    createBusy = true
    try {
      commitName()
      // Opening the room starts the session: createRoom drops the host
      // straight into choosing. No lobby hold, no start gate.
      await createRoom(kind, listSize, tvMode)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Could not load your titles.'
      // Saved token rejected by the server: send them back to sign in again
      // rather than leaving a dead-end error on the create step.
      if (/\((401|403)\)/.test(msg)) {
        signinError =
          S.library?.authMode === 'apikey'
            ? 'Your saved API key was rejected — enter it again.'
            : 'Your saved sign-in has expired — enter your password again.'
        step = 'signin'
      } else {
        createError = msg
      }
    } finally {
      createBusy = false
    }
  }
</script>

<svelte:window onhashchange={checkJoinHash} />

<div class="pane">
  {#if step === 'home'}
    <p class="eyebrow">Movie night, settled</p>
    <h1 class="hero">Nobody picks.<br /><em>Everybody swipes.</em></h1>
    <p class="tagline">Swipe. Match. Watch.</p>
    <p class="lede">Tindarr shows you your movies and TV shows, and you swipe until one title is left standing.</p>

    <div class="decofan" aria-hidden="true">
      <span class="glow"></span>
      <div class="sheet s-l"><Deco variant="a" /></div>
      <div class="sheet s-r"><Deco variant="c" /></div>
      <div class="sheet s-c"><Deco variant="b" /></div>
    </div>

    <div class="joinpanel">
      <h2>Got a code from a friend?</h2>
      <p class="sml">Type the 4 letters they sent you. That's it — no account, no setup.</p>
      <label for="joincode" style="position:absolute;left:-9999px">Room code</label>
      <input
        class="codefield"
        id="joincode"
        type="text"
        maxlength="4"
        placeholder="CODE"
        autocomplete="off"
        spellcheck="false"
        bind:value={joinCode}
        onkeydown={(e) => e.key === 'Enter' && doJoin()}
      />
      {#if S.joinError}<p class="err">{S.joinError}</p>{/if}
      {#if S.sessionLocked}<p class="err">Session in progress — this room locked when elimination started.</p>{/if}
      {#if S.joinErrorDetail && (S.joinError || S.sessionLocked)}
        <p class="tiny" style="margin-top:4px;opacity:.75;font-family:var(--mono);font-size:10.5px">{S.joinErrorDetail}</p>
      {/if}
      <div class="field" style="margin:12px 0 0">
        <label for="joinname">Your name (optional)</label>
        <input id="joinname" type="text" placeholder={namePlaceholder} bind:value={nameField} maxlength="18" />
      </div>
      <button class="btn" style="margin-top:12px" onclick={doJoin} disabled={S.connecting}>
        {#if S.connecting}<span class="spin"></span> Joining…{:else}Join{/if}
      </button>
    </div>

    <div class="orbar"><span>or start your own</span></div>

    <button class="btn ghost" onclick={() => (step = 'signin')}>Create room</button>
    <p class="tiny">Starting a room needs your Jellyfin login. Credentials are used in the browser only to connect directly to your Jellyfin instance. Peer communication over RTC is used to relay the list of titles.</p>
  {:else if step === 'signin'}
    <button class="backlink" onclick={() => (step = 'home')}>‹ Back</button>
    <p class="steptag">Step 1 of 2 · Your library</p>

    {#if S.library}
      <div class="saved">
        <div class="savedbody">
          <div class="st">Welcome back, {S.library.username}</div>
          <div class="ss">Saved library · {S.library.serverUrl.replace(/^https?:\/\//, '')}</div>
        </div>
        <button onclick={() => { step = 'kind'; void loadCounts() }}>Use saved</button>
        <button class="forget" onclick={forgetLibrary}>Forget</button>
      </div>
    {/if}

    <div class="field">
      <label for="srv">Jellyfin server</label>
      <input id="srv" type="url" placeholder="https://your-server.example:8096" bind:value={server} />
      {#if mixedContent}
        <p class="err">
          That's an http:// server, and this page is on HTTPS — the browser will block the connection before it starts.
          <button class="backlink" style="margin:4px 0 0;color:#c084fc" onclick={() => { backFrom = 'signin'; step = 'https' }}>Why, and what to do about it ›</button>
        </p>
      {/if}
    </div>
    <p class="seglabel">How are you signing in?</p>
    <div class="seg" style="margin-bottom:14px">
      <button class:on={authMode === 'password'} onclick={() => { authMode = 'password'; signinError = '' }}>Password</button>
      <button class:on={authMode === 'apikey'} onclick={() => { authMode = 'apikey'; signinError = '' }}>API key</button>
    </div>

    {#if authMode === 'apikey'}
      <div class="field">
        <label for="key">API key</label>
        <input id="key" type="password" placeholder="API key" autocomplete="off" spellcheck="false" bind:value={apiKey} onkeydown={(e) => e.key === 'Enter' && doSignIn()} />
        {#if signinError}<p class="err">{signinError}</p>{/if}
        <p class="tiny" style="margin:6px 0 0;text-align:left">
          {#if apiKeysUrl}<a href={apiKeysUrl} target="_blank" rel="noreferrer noopener">Generate an API Key</a>{:else}Generate an API key in Jellyfin under Dashboard › API keys{/if}.
        </p>
      </div>

      <button class="btn" onclick={doSignIn} disabled={signinBusy || !server}>
        {#if signinBusy}<span class="spin"></span> Connecting…{:else}Continue{/if}
      </button>
    {:else}
      <div class="field">
        <label for="usr">Username</label>
        <input id="usr" type="text" placeholder="Jellyfin username" bind:value={username} />
      </div>
      <div class="field">
        <label for="pwd">Password</label>
        <input id="pwd" type="password" placeholder="Password" bind:value={password} onkeydown={(e) => e.key === 'Enter' && doSignIn()} />
        {#if signinError}<p class="err">{signinError}</p>{/if}
      </div>

      <button class="btn" onclick={doSignIn} disabled={signinBusy || !server || !username}>
        {#if signinBusy}<span class="spin"></span> Connecting…{:else}Connect library{/if}
      </button>
    {/if}
    <p class="tiny">Credentials are used in the browser only to connect directly to your Jellyfin instance. Peer communication over RTC is used to relay the list of titles.</p>
  {:else if step === 'pickuser'}
    <button class="backlink" onclick={() => (step = 'signin')}>‹ Back</button>
    <p class="steptag">Step 1 of 2 · Your library</p>

    <h2 style="font-size:22px;font-weight:800;letter-spacing:-.03em;margin:0 0 6px">Whose library?</h2>
    <p class="lede">Pick the user whose watched titles the room should follow.</p>

    <div class="panel userpick" style="padding:6px 16px">
      {#each users as user (user.id)}
        <button onclick={() => pickUser(user)}>
          <Avatar name={user.name} />
          <span class="pname">{user.name}</span>
        </button>
      {/each}
    </div>
  {:else if step === 'kind'}
    <button class="backlink" onclick={() => (step = authMode === 'apikey' && users.length > 0 ? 'pickuser' : 'signin')}>‹ Back</button>
    <p class="steptag">Step 2 of 2 · What are we watching?</p>

    <h2 style="font-size:22px;font-weight:800;letter-spacing:-.03em;margin:0 0 6px">Movies or TV?</h2>
    <p class="lede">Pick one. Tindarr only shows what nobody in the room has watched yet.</p>

    <div class="kindpick">
      <button class="kindopt" class:on={kind === 'Movies'} onclick={() => (kind = 'Movies')}>
        <span class="kindart" aria-hidden="true"><Deco variant="b" /></span>
        <span class="kindname">Movies</span>
        <span class="kindsub">
          {#if counts.movies === null}Counting…{:else}{counts.movies} unwatched {counts.movies === 1 ? 'movie' : 'movies'}{/if}
        </span>
      </button>
      <button class="kindopt" class:on={kind === 'TV'} onclick={() => (kind = 'TV')}>
        <span class="kindart" aria-hidden="true"><Deco variant="c" /></span>
        <span class="kindname">TV</span>
        <span class="kindsub">
          {#if counts.tv === null}Counting…{:else}{counts.tv} {counts.tv === 1 ? 'show' : 'shows'} with unwatched episodes{/if}
        </span>
      </button>
    </div>

    {#if kind === 'TV'}
      <!-- extra TV-only choice: NextUp only surfaces started shows, so
           unstarted ones get their own path (fetchNewShows) -->
      <p class="seglabel">Which shows?</p>
      <div class="kindpick">
        <button class="kindopt" class:on={tvMode === 'new'} onclick={() => (tvMode = 'new')}>
          <span class="kindname">New</span>
          <span class="kindsub">Shows nobody has started yet</span>
        </button>
        <button class="kindopt" class:on={tvMode === 'continue'} onclick={() => (tvMode = 'continue')}>
          <span class="kindname">Continue watching</span>
          <span class="kindsub">Next episodes of shows already started</span>
        </button>
      </div>
    {/if}

    <p class="seglabel">How many titles?</p>
    <div class="seg" style="margin-bottom:16px">
      <button class:on={listSize === '10'} onclick={() => (listSize = '10')}>Newest 10</button>
      <button class:on={listSize === '20'} onclick={() => (listSize = '20')}>Newest 20</button>
      <button class:on={listSize === '50'} onclick={() => (listSize = '50')}>Newest 50</button>
      <button class:on={listSize === 'all'} onclick={() => (listSize = 'all')}>All</button>
    </div>

    {#if createError}<p class="err" style="margin-bottom:10px">{createError}</p>{/if}
    <button class="btn" onclick={doCreate} disabled={createBusy}>
      {#if createBusy}<span class="spin"></span> Opening…{:else}Open the room{/if}
    </button>
  {:else if step === 'https'}
    <button class="backlink" onclick={() => (step = backFrom)}>‹ Back</button>
    <p class="steptag">Mixed content, explained</p>

    <h2 style="font-size:22px;font-weight:800;letter-spacing:-.03em;margin:0 0 6px">Your server needs HTTPS here</h2>
    <p class="lede">
      This page is served over HTTPS, and browsers refuse to let a secure page talk to an insecure
      <span style="font-family:var(--mono)">http://</span> server — the request is blocked before it leaves
      your device. It's a browser rule (mixed content), not a Tindarr one.
    </p>

    <div class="panel">
      <p class="eyebrow">Ways out</p>
      <p class="lede" style="margin-bottom:10px"><b style="color:var(--text)">1. Put Jellyfin behind HTTPS.</b> A reverse proxy (Caddy, nginx + Let's Encrypt, Traefik) or a tunnel (Tailscale, Cloudflare Tunnel) gives your server a certificate. This is the durable fix.</p>
      <p class="lede" style="margin-bottom:0"><b style="color:var(--text)">2. Run Tindarr over plain HTTP yourself.</b> Serve this app from inside your network with the Docker image, and http:// servers are allowed — a plain-HTTP page has no mixed-content rule.</p>
    </div>

    <div class="panel" style="font-family:var(--mono);font-size:12px;color:var(--muted);word-break:break-all">
      docker run -p 8080:80 registry.home.zxcv.com.au/tindarr:latest
    </div>

    <button class="btn ghost" onclick={() => (step = backFrom)}>Got it</button>
  {/if}
</div>
