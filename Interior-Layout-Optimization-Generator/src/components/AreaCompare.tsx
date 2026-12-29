import { useState } from 'react'
import { AlertTriangle, ChartPie, Download } from 'lucide-react'
import { areaColors, areaCsv, areaReport, areaTable, percent, type AreaReport } from '../engine/areas'
import { gross, strategies, type Project, type Variant } from '../engine/model'
import { download } from '../engine/io'

function Bar({ report, highlight }: { report: AreaReport; highlight?: string }) {
  return (
    <div className="area-bar" aria-label="外框面积构成">
      {!report.issue &&
        report.rows.map((r) => (
          <i
            key={r.key}
            style={{
              backgroundColor: areaColors[r.kind],
              width: `${r.share}%`,
              opacity: highlight && highlight !== r.key ? 0.28 : 1,
            }}
            title={`${r.name} · ${r.sqm.toFixed(2)} ㎡ · ${percent(r.share)}`}
          />
        ))}
    </div>
  )
}
export function AreaSummary({ p, v, show }: { p: Project; v: Variant; show: () => void }) {
  const report = areaReport(p.boundary, v)
  return (
    <button className="area-summary" onClick={show}>
      <span>
        <ChartPie size={14} />
        面积占比<small>{report.issue ? '待校正' : '对比三套方案 ›'}</small>
      </span>
      <Bar report={report} />
    </button>
  )
}
export function AreaCompare({ p }: { p: Project }) {
  const [byType, setByType] = useState(false),
    [highlight, focus] = useState<string>()
  const { variants, reports, rows } = areaTable(p, byType)
  return (
    <div className="areas">
      <div className="area-head">
        <div>
          外框面积 <b>{gross(p.boundary).toFixed(2)} ㎡</b>
        </div>
        <div className="area-switch">
          {['逐个房间', '按类型合计'].map((t, i) => (
            <button
              key={t}
              aria-pressed={byType === !!i}
              onClick={() => {
                setByType(!!i)
                focus(undefined)
              }}
            >
              {t}
            </button>
          ))}
        </div>
        <button
          className="btn btn-small"
          onClick={() => download(`${p.name}-面积对比.csv`, areaCsv(p, byType), 'text/csv')}
        >
          <Download size={14} />
          导出 CSV
        </button>
      </div>
      <div className="areas-scroll">
        <table className="area-table">
          <thead>
            <tr>
              <th>
                空间名称<small>面积 / 外框占比</small>
              </th>
              {variants.map((v, i) => (
                <th key={v.id} className={v.id === p.active ? 'area-active' : ''}>
                  <span>
                    方案 {v.id}　{strategies[v.id].title}
                    {v.id === p.active && <em>当前</em>}
                  </span>
                  {reports[i].issue ? (
                    <small className="area-issue">
                      <AlertTriangle size={13} />
                      {reports[i].issue}，占比暂停
                    </small>
                  ) : (
                    <Bar report={reports[i]} highlight={highlight} />
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} onMouseEnter={() => focus(row.key)} onMouseLeave={() => focus(undefined)}>
                <th>
                  <span>
                    <i style={{ background: areaColors[row.kind] }} />
                    {row.name}
                  </span>
                </th>
                {row.cells.map((c, i) => (
                  <td key={variants[i].id} className={p.active === variants[i].id ? 'area-active' : ''}>
                    {c ? (
                      <div>
                        <span>
                          {c.sqm.toFixed(2)} <small>㎡</small>
                        </span>
                        <div className="area-track">
                          {c.share !== null && (
                            <i style={{ background: areaColors[c.kind], width: `${c.share}%` }} />
                          )}
                        </div>
                        <b>{percent(c.share)}</b>
                      </div>
                    ) : (
                      <small>未设置</small>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th>合计</th>
              {reports.map((r, i) => (
                <td key={i}>
                  {r.issue ? (
                    '需校正'
                  ) : (
                    <div>
                      <span>{r.total.toFixed(2)} ㎡</span>
                      <b>100.0%</b>
                    </div>
                  )}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="helper mt-3">
        占比 = 空间面积 ÷
        实际外框面积，含阳台和过道。未分配包含未划入房间的墙体等余量。面积未扣墙厚；占比按未舍入面积分配至
        0.1%。
      </p>
    </div>
  )
}
