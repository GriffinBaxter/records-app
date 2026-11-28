import { useState, type FormEvent } from "react";

interface LoginScreenProps {
  error: string;
  pending: boolean;
  onSubmit: (username: string, password: string) => void;
}

export function LoginScreen({ error, pending, onSubmit }: LoginScreenProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !username.trim() || !password) {
      return;
    }
    onSubmit(username.trim(), password);
  }

  return (
    <main className="login-screen">
      <form className="login-card" method="post" onSubmit={handleSubmit}>
        <span aria-hidden="true" className="login-mark">
          R
        </span>
        <h1>Sign in to Records</h1>
        <p className="login-intro">
          Enter the username and password configured for this server.
        </p>
        <label className="field">
          <span>Username</span>
          <input
            autoComplete="username"
            autoFocus
            name="username"
            onChange={(event) => setUsername(event.target.value)}
            required
            type="text"
            value={username}
          />
        </label>
        <label className="field">
          <span>Password</span>
          <input
            autoComplete="current-password"
            name="password"
            onChange={(event) => setPassword(event.target.value)}
            required
            type="password"
            value={password}
          />
        </label>
        {error && (
          <p className="login-error" role="alert">
            {error}
          </p>
        )}
        <button
          className="button button-primary login-submit"
          disabled={pending}
          type="submit"
        >
          {pending ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
