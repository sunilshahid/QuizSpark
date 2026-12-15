import React, { useState } from 'react';
import { AlertTriangle, Eye, EyeOff, Flame, LogOut, Pencil, RefreshCw, Save, UserPlus, UserRound, X } from 'lucide-react';
import { api } from '../api';

export default function ProfileModal({ learner, onUpdated, onSwitchUser, onLogout, onClose }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(learner?.name || '');
  const [username, setUsername] = useState(learner?.username || '');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [age, setAge] = useState(String(learner?.age || ''));
  const [gender, setGender] = useState(learner?.gender || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!learner) return null;

  const missingRecovery = !learner.username || !learner.has_password;

  async function handleSave(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        age: Number(age),
        gender,
      };
      if (username.trim()) payload.username = username.trim().toLowerCase();
      if (password) payload.password = password;

      const { learner: updated } = await api.updateLearnerProfile(payload);
      onUpdated(updated);
      setPassword('');
      setEditing(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 max-h-[92vh] overflow-y-auto animate-pop-in space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="shrink-0 h-11 w-11 rounded-xl bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <UserRound className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Your Profile</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                View or update your details anytime.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!editing ? (
          <div className="space-y-4">
            {missingRecovery && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Set a unique <strong>Username &amp; Password</strong> in <strong>Edit Details</strong> so you can sign back in if you clear browser history.
                </span>
              </div>
            )}

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Name</span>
                <span className="font-bold text-slate-900 dark:text-white">{learner.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Username</span>
                <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                  {learner.username ? `@${learner.username}` : 'Not set'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Age</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">{learner.age}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Gender</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">{learner.gender}</span>
              </div>
              <div className="flex justify-between pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5 text-orange-500" /> Best Streak
                </span>
                <span className="font-extrabold text-orange-500">{learner.best_streak || 0}</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2.5 px-4 text-sm transition"
              >
                <Pencil className="w-4 h-4 shrink-0" />
                Edit Details
              </button>
              <button
                type="button"
                onClick={onSwitchUser}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold py-2.5 px-4 text-sm hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <UserPlus className="w-4 h-4 shrink-0" />
                Switch / Sign In
              </button>
            </div>

            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-300 font-semibold py-2 text-xs hover:border-indigo-400 transition"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              Refresh App for Latest Updates
            </button>

            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 font-semibold py-2.5 text-sm hover:bg-rose-100 dark:hover:bg-rose-950/60 transition"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                Log Out
              </button>
            )}
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Name
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Unique Username
              </label>
              <input
                type="text"
                required={!learner.username}
                minLength={3}
                maxLength={40}
                value={username}
                onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9_.]/g, ''))}
                placeholder="e.g., sunil_20"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {learner.has_password ? 'New Password / PIN (leave blank to keep current)' : 'Set Password / PIN (4+ chars)'}
              </label>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  required={!learner.has_password}
                  minLength={4}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="4+ characters or digits"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-3.5 pr-9 py-2.5 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((s) => !s)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Age
                </label>
                <input
                  type="number"
                  required
                  min={5}
                  max={120}
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Gender
                </label>
                <select
                  required
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm"
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                  <option value="Prefer not to say">Prefer not to say</option>
                </select>
              </div>
            </div>

            {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 py-2.5 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white py-2.5 text-sm font-semibold"
              >
                <Save className="w-4 h-4 shrink-0" />
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
