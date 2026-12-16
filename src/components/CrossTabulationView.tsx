import { useMemo, useState } from 'react';
import { Grid, Sparkles } from 'lucide-react';
import type { SurveyDoc, SurveyQuestion, SurveyResponseDoc } from '../types/survey';

interface CrossTabulationViewProps {
  survey: SurveyDoc;
  responses: SurveyResponseDoc[];
}

export function CrossTabulationView({ survey, responses }: CrossTabulationViewProps) {
  const eligibleQuestions = useMemo(
    () => survey.questions.filter((q) => q.type === 'multiple_choice' || q.type === 'rating'),
    [survey.questions]
  );

  const [rowQId, setRowQId] = useState<string>(eligibleQuestions[0]?.id || '');
  const [colQId, setColQId] = useState<string>(eligibleQuestions[1]?.id || eligibleQuestions[0]?.id || '');

  const rowQuestion = survey.questions.find((q) => q.id === rowQId);
  const colQuestion = survey.questions.find((q) => q.id === colQId);

  const getQuestionValues = (q?: SurveyQuestion): string[] => {
    if (!q) return [];
    if (q.type === 'multiple_choice') {
      return q.options || [];
    }
    if (q.type === 'rating') {
      const min = q.minRating ?? 1;
      const max = q.maxRating ?? 5;
      return Array.from({ length: max - min + 1 }, (_, i) => String(min + i));
    }
    return [];
  };

  const rowValues = getQuestionValues(rowQuestion);
  const colValues = getQuestionValues(colQuestion);

  const matrixData = useMemo(() => {
    if (!rowQuestion || !colQuestion || rowValues.length === 0 || colValues.length === 0) {
      return { counts: {}, rowTotals: {}, colTotals: {}, grandTotal: 0 };
    }

    const counts: Record<string, Record<string, number>> = {};
    const rowTotals: Record<string, number> = {};
    const colTotals: Record<string, number> = {};
    let grandTotal = 0;

    rowValues.forEach((rVal) => {
      counts[rVal] = {};
      rowTotals[rVal] = 0;
      colValues.forEach((cVal) => {
        counts[rVal][cVal] = 0;
        colTotals[cVal] = 0;
      });
    });

    responses.forEach((resp) => {
      const rValRaw = resp.answers?.[rowQuestion.id];
      const cValRaw = resp.answers?.[colQuestion.id];

      const rList = Array.isArray(rValRaw) ? rValRaw.map(String) : [String(rValRaw || '')];
      const cList = Array.isArray(cValRaw) ? cValRaw.map(String) : [String(cValRaw || '')];

      rList.forEach((rVal) => {
        if (!rowValues.includes(rVal)) return;
        cList.forEach((cVal) => {
          if (!colValues.includes(cVal)) return;
          counts[rVal][cVal] = (counts[rVal][cVal] || 0) + 1;
          rowTotals[rVal] = (rowTotals[rVal] || 0) + 1;
          colTotals[cVal] = (colTotals[cVal] || 0) + 1;
          grandTotal += 1;
        });
      });
    });

    return { counts, rowTotals, colTotals, grandTotal };
  }, [responses, rowQuestion, colQuestion, rowValues, colValues]);

  if (eligibleQuestions.length < 1) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        Cross-tabulation matrix requires at least one multiple-choice or rating question.
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-800 text-xs font-semibold">
              <Grid className="w-3.5 h-3.5 text-slate-600" />
              <span>Contingency Matrix</span>
            </span>
          </div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Cross-Tabulation Analysis
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Compare response distributions between two survey questions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Row Question (Y)</label>
            <select
              value={rowQId}
              onChange={(e) => setRowQId(e.target.value)}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
            >
              {eligibleQuestions.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Column Question (X)</label>
            <select
              value={colQId}
              onChange={(e) => setColQId(e.target.value)}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
            >
              {eligibleQuestions.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
              <th className="py-3 px-4 border-r border-slate-200 min-w-[200px]">
                {rowQuestion?.label || 'Row'} \ {colQuestion?.label || 'Col'}
              </th>
              {colValues.map((cVal) => (
                <th key={cVal} className="py-3 px-4 text-center border-r border-slate-200 font-mono">
                  {cVal}
                </th>
              ))}
              <th className="py-3 px-4 text-center font-mono bg-slate-100">Row Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-xs">
            {rowValues.map((rVal) => {
              const rowTotal = matrixData.rowTotals[rVal] || 0;
              return (
                <tr key={rVal} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-medium text-slate-900 border-r border-slate-200 bg-slate-50/50">
                    {rVal}
                  </td>
                  {colValues.map((cVal) => {
                    const count = matrixData.counts[rVal]?.[cVal] || 0;
                    const pct = rowTotal > 0 ? Math.round((count / rowTotal) * 100) : 0;
                    return (
                      <td key={cVal} className="py-3 px-4 text-center border-r border-slate-200 font-mono">
                        <span className="font-bold text-slate-900 block">{count}</span>
                        <span className="text-[10px] text-slate-500">{pct}%</span>
                      </td>
                    );
                  })}
                  <td className="py-3 px-4 text-center font-mono font-bold text-slate-900 bg-slate-50/80">
                    {rowTotal}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-300 bg-slate-50 text-xs font-semibold text-slate-900">
              <td className="py-3 px-4 border-r border-slate-200">Column Total</td>
              {colValues.map((cVal) => (
                <td key={cVal} className="py-3 px-4 text-center border-r border-slate-200 font-mono">
                  {matrixData.colTotals[cVal] || 0}
                </td>
              ))}
              <td className="py-3 px-4 text-center font-mono font-bold bg-slate-200 text-slate-900">
                {matrixData.grandTotal}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
