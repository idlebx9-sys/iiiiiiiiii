import { Shield } from 'lucide-react';
import { formatTimestamp } from '../../lib/validation';
import { AUDIT_ACTION_LABELS, type AuditLogRecord } from '../../types';

interface AuditLogTabProps {
  logs: AuditLogRecord[];
}

export function AuditLogTab({ logs }: AuditLogTabProps) {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-white mb-1">سجل النشاطات الأمني</h1>
        <p className="text-sm text-[#A69EC0]">
          سجل توثيق يعرض محاولات الدخول الناجحة والفاشلة وجميع الإجراءات الإدارية التي تمت على الموقع.
        </p>
      </div>

      {logs.length === 0 ? (
        <div className="rounded-xl border border-[#241D3A] bg-[#13101E] p-12 text-center">
          <Shield className="w-9 h-9 text-[#C4B5FD] mx-auto mb-3" />
          <p className="text-sm text-[#A69EC0]">لا توجد نشاطات مسجلة حتى الآن.</p>
        </div>
      ) : (
        <div className="rounded-xl border border-[#241D3A] bg-[#13101E] overflow-x-auto">
          <table className="w-full text-sm text-right min-w-[640px]">
            <thead className="border-b border-[#241D3A] text-xs text-[#A69EC0]">
              <tr>
                <th className="py-3.5 px-4 font-semibold">التاريخ والوقت</th>
                <th className="py-3.5 px-4 font-semibold">نوع العملية</th>
                <th className="py-3.5 px-4 font-semibold">التفاصيل</th>
                <th className="py-3.5 px-4 font-semibold">المستخدم</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#241D3A]">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-[#1A1529] transition-colors">
                  <td
                    dir="ltr"
                    className="py-3.5 px-4 font-mono tabular-nums text-xs text-[#A69EC0] whitespace-nowrap text-right"
                  >
                    {formatTimestamp(log.createdAt)}
                  </td>
                  <td
                    className={`py-3.5 px-4 text-xs font-semibold whitespace-nowrap ${
                      log.action === 'admin_login_failed' ? 'text-[#FCA5A5]' : 'text-[#C4B5FD]'
                    }`}
                  >
                    {AUDIT_ACTION_LABELS[log.action] || log.action}
                  </td>
                  <td className="py-3.5 px-4 text-[#E5E0F2]">{log.summary}</td>
                  <td
                    dir="ltr"
                    className="py-3.5 px-4 font-mono text-xs text-[#A69EC0] whitespace-nowrap text-right"
                  >
                    {log.actor}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
