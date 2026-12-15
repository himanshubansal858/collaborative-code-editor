export default function AuthPanel({ user, loading, onSignOut }) {
  if (loading) {
    return <p role="status">Checking sign-in…</p>;
  }

  if (!user) {
    return (
      <section className="auth-panel">
        <span>Sign in to create or join an editor room.</span>
        <button
          type="button"
          onClick={() => {
            window.location.href = "/auth/google";
          }}
        >
          Sign in with Google
        </button>
      </section>
    );
  }

  return (
    <section className="auth-panel" aria-label="Account">
      {user.picture && (
        <img src={user.picture} alt="" referrerPolicy="no-referrer" />
      )}
      <span>{user.name}</span>
      <button type="button" onClick={onSignOut}>Sign out</button>
    </section>
  );
}
