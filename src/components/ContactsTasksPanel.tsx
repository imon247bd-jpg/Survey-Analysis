import { useState } from 'react';
import { CheckSquare, ExternalLink, Plus, RefreshCw, UserCheck, Users } from 'lucide-react';

interface GoogleContact {
  resourceName: string;
  name: string;
  email: string;
  phone: string;
}

interface GoogleTask {
  id: string;
  title: string;
  status: string;
  due?: string;
}

interface ContactsTasksPanelProps {
  token: string | null;
}

export function ContactsTasksPanel({ token }: ContactsTasksPanelProps) {
  const [activeTab, setActiveTab] = useState<'contacts' | 'tasks'>('contacts');
  const [contacts, setContacts] = useState<GoogleContact[]>([]);
  const [selectedContact, setSelectedContact] = useState<GoogleContact | null>(null);
  const [tasks, setTasks] = useState<GoogleTask[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // New task form state
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [addingTask, setAddingTask] = useState(false);

  const fetchContacts = async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        'https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses,phoneNumbers',
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok) throw new Error('Failed to fetch Google Contacts.');
      const data = await res.json();
      const fetched: GoogleContact[] = (data.connections || []).map((c: any) => ({
        resourceName: c.resourceName,
        name: c.names?.[0]?.displayName || 'Unnamed Contact',
        email: c.emailAddresses?.[0]?.value || 'No email',
        phone: c.phoneNumbers?.[0]?.value || 'No phone',
      }));
      setContacts(fetched);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error fetching contacts.');
    } finally {
      setLoading(false);
    }
  };

  const fetchTasks = async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      // First get task lists
      const listRes = await fetch('https://tasks.googleapis.com/tasks/v1/users/@me/lists', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!listRes.ok) throw new Error('Failed to fetch Google Task lists.');
      const listData = await listRes.json();
      const defaultListId = listData.items?.[0]?.id;

      if (!defaultListId) {
        setTasks([]);
        return;
      }

      const tasksRes = await fetch(
        `https://tasks.googleapis.com/tasks/v1/lists/${defaultListId}/tasks`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!tasksRes.ok) throw new Error('Failed to fetch Google Tasks.');
      const tasksData = await tasksRes.json();
      const fetchedTasks: GoogleTask[] = (tasksData.items || []).map((t: any) => ({
        id: t.id,
        title: t.title || 'Untitled Task',
        status: t.status,
        due: t.due ? new Date(t.due).toLocaleDateString() : undefined,
      }));
      setTasks(fetchedTasks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error fetching tasks.');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !newTaskTitle.trim()) return;
    setAddingTask(true);
    try {
      const listRes = await fetch('https://tasks.googleapis.com/tasks/v1/users/@me/lists', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const listData = await listRes.json();
      const defaultListId = listData.items?.[0]?.id;
      if (!defaultListId) throw new Error('No task list found');

      const res = await fetch(
        `https://tasks.googleapis.com/tasks/v1/lists/${defaultListId}/tasks`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ title: newTaskTitle.trim() }),
        }
      );
      if (!res.ok) throw new Error('Failed to create task.');
      setNewTaskTitle('');
      await fetchTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error creating task.');
    } finally {
      setAddingTask(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Google Contacts & Tasks Integration
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Manage respondent address books and survey follow-up task lists directly from Google Workspace.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => {
              setActiveTab('contacts');
              if (contacts.length === 0) fetchContacts();
            }}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              activeTab === 'contacts' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Contacts ({contacts.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('tasks');
              if (tasks.length === 0) fetchTasks();
            }}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              activeTab === 'tasks' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Google Tasks ({tasks.length})
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg p-3">
          {error}
        </div>
      )}

      {activeTab === 'contacts' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <Users className="w-4 h-4 text-slate-600" />
              <span>Google Contacts Directory</span>
            </div>
            <button
              type="button"
              onClick={fetchContacts}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh Contacts</span>
            </button>
          </div>

          {loading ? (
            <div className="py-10 text-center text-xs text-slate-500">Loading contacts...</div>
          ) : contacts.length === 0 ? (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-8 text-center">
              <p className="text-sm text-slate-600 mb-3">No contacts loaded or permission required.</p>
              <button
                type="button"
                onClick={fetchContacts}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Fetch Google Contacts
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {selectedContact && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-center justify-between text-xs text-emerald-900">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      Selected respondent: <strong className="font-semibold text-emerald-950">{selectedContact.name}</strong> ({selectedContact.email})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedContact(null)}
                    className="text-xs text-emerald-700 hover:text-emerald-900 font-semibold cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              )}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4">Name</th>
                      <th className="py-3 px-4">Email</th>
                      <th className="py-3 px-4">Phone</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {contacts.map((c) => {
                      const isSelected = selectedContact?.resourceName === c.resourceName;
                      return (
                        <tr key={c.resourceName} className={`hover:bg-slate-50 ${isSelected ? 'bg-emerald-50/50' : ''}`}>
                          <td className="py-3 px-4 font-medium text-slate-900">{c.name}</td>
                          <td className="py-3 px-4 font-mono text-slate-600">{c.email}</td>
                          <td className="py-3 px-4 font-mono text-slate-600">{c.phone}</td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedContact(c)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded cursor-pointer transition-colors ${
                                isSelected
                                  ? 'text-emerald-800 bg-emerald-100 border border-emerald-300'
                                  : 'text-slate-700 bg-white border border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>{isSelected ? 'Selected' : 'Select'}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <CheckSquare className="w-4 h-4 text-slate-600" />
              <span>Google Tasks Follow-ups</span>
            </div>
            <button
              type="button"
              onClick={fetchTasks}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh Tasks</span>
            </button>
          </div>

          <form onSubmit={handleCreateTask} className="flex gap-2">
            <input
              type="text"
              required
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="Add survey follow-up task..."
              className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={addingTask}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Task</span>
            </button>
          </form>

          {loading ? (
            <div className="py-10 text-center text-xs text-slate-500">Loading tasks...</div>
          ) : tasks.length === 0 ? (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-8 text-center">
              <p className="text-sm text-slate-600 mb-3">No tasks found or permission required.</p>
              <button
                type="button"
                onClick={fetchTasks}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Fetch Google Tasks
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {tasks.map((t) => (
                <div
                  key={t.id}
                  className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={t.status === 'completed'}
                      onChange={() => {}}
                      className="w-4 h-4 rounded border-slate-300 text-slate-900"
                    />
                    <span className={`font-medium truncate ${t.status === 'completed' ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                      {t.title}
                    </span>
                  </div>
                  {t.due && <span className="font-mono text-[11px] text-slate-500 shrink-0">Due: {t.due}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
