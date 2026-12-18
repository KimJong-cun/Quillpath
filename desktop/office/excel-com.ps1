$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new()

function Check-Cancel {
    if ([IO.File]::Exists($job.cancelFile)) { throw 'Excel 操作已取消' }
}

function Get-Sheet($name) {
    if (!$name) { return $book.ActiveSheet }
    try { return $book.Worksheets.Item([string]$name) }
    catch { throw "工作表不存在：$name" }
}

function Get-CellState($cell) {
    $formula = if ($cell.HasFormula) { [string]$cell.Formula } else { '' }
    [pscustomobject]@{ formula = $formula; value = $cell.Value2 }
}

function Format-State($state) {
    if ($state.formula) { return ('{0} [{1}]' -f $state.formula, $state.value) }
    if ($null -eq $state.value -or ($state.value -is [string] -and $state.value.Length -eq 0)) { return '（空）' }
    return [string]$state.value
}

function Read-Workbook {
    $lines = [Collections.Generic.List[string]]::new()
    if (!$job.range) {
        $lines.Add('工作表概览')
        $count = $book.Worksheets.Count
        for ($i = 1; $i -le [Math]::Min($count, 100); $i++) {
            Check-Cancel
            $sheet = $book.Worksheets.Item($i)
            $used = $sheet.UsedRange
            $lines.Add(('{0}：{1}，{2} 行 × {3} 列' -f $sheet.Name, $used.Address(0, 0), $used.Rows.Count, $used.Columns.Count))
        }
        if ($count -gt 100) { $lines.Add("共 $count 张工作表，以上为前 100 张。") }
        return $lines -join [Environment]::NewLine
    }
    $sheet = Get-Sheet $job.range.sheet
    $range = $sheet.Range($job.range.address)
    $rows = $range.Rows.Count
    $columns = $range.Columns.Count
    $lines.Add(('{0}!{1}' -f $sheet.Name, $range.Address(0, 0)))
    $shown = 0
    $length = $lines[0].Length
    for ($row = 1; $row -le $rows; $row++) {
        Check-Cancel
        for ($column = 1; $column -le $columns; $column++) {
            if ($shown -ge 400 -or $length -ge 11000) { break }
            $cell = $range.Cells.Item($row, $column)
            $state = Format-State (Get-CellState $cell)
            if ($state.Length -gt 1000) { $state = $state.Substring(0, 1000) + '…' }
            $line = '{0}：{1}' -f $cell.Address(0, 0), $state
            $lines.Add($line)
            $length += $line.Length + 1
            $shown++
        }
        if ($shown -ge 400 -or $length -ge 11000) { break }
    }
    if ($shown -lt $rows * $columns) { $lines.Add('结果已截断，可指定更小的区域继续读取。') }
    return $lines -join [Environment]::NewLine
}

function Set-CellValue($cell, $value) {
    if ($null -eq $value -or ($value -is [string] -and !$value.Length)) {
        $null = $cell.ClearContents()
    } elseif ($value -is [string]) {
        if ($value.StartsWith('=')) { $cell.Formula = $value }
        else { $cell.Value2 = "'" + $value }
    } elseif ($value -is [bool]) {
        $null = $cell.GetType().InvokeMember('Value2', [Reflection.BindingFlags]::SetProperty, $null, $cell, @($value))
    } else {
        $cell.Value2 = [double]$value
    }
}

function Edit-Workbook {
    $summaries = [Collections.Generic.List[string]]::new()
    foreach ($operation in $job.operations) {
        Check-Cancel
        $sheet = Get-Sheet $operation.sheet
        $range = $sheet.Range($operation.address)
        $fill = $operation.tool -eq 'fill_formula'
        $cells = [Collections.Generic.List[object]]::new()
        $height = if ($fill) { $range.Rows.Count } else { $operation.values.Count }
        for ($row = 1; $row -le $height; $row++) {
            Check-Cancel
            $width = if ($fill) { $range.Columns.Count } else { $operation.values[$row - 1].Count }
            for ($column = 1; $column -le $width; $column++) {
                if ($range.Row + $row - 1 -gt 1048576 -or $range.Column + $column - 1 -gt 16384) { throw '写入超出工作表范围' }
                $cell = $range.Cells.Item($row, $column)
                $before = Get-CellState $cell
                if (!$operation.allow_overwrite -and ($before.formula -or $null -ne $before.value)) {
                    throw "目标单元格 $($sheet.Name)!$($cell.Address(0, 0)) 已有内容，请确认后设置 allow_overwrite=true"
                }
                if ($cell.MergeCells) { throw '写入区域包含合并单元格' }
                $value = if (!$fill) { $operation.values[$row - 1][$column - 1] }
                $cells.Add([pscustomobject]@{row = $row; column = $column; before = $before; value = $value})
            }
        }
        Check-Cancel
        if ($fill) {
            $first = $range.Cells.Item(1, 1)
            $first.Formula = $operation.formula
            if ($height * $width -gt 1) { $range.FormulaR1C1 = $first.FormulaR1C1 }
        } else {
            foreach ($item in $cells) {
                if ($item.column -eq 1) { Check-Cancel }
                Set-CellValue ($range.Cells.Item($item.row, $item.column)) $item.value
            }
        }
        $excel.Calculate()
        $changed = 0
        $examples = [Collections.Generic.List[string]]::new()
        foreach ($item in $cells) {
            if ($item.column -eq 1) { Check-Cancel }
            $cell = $range.Cells.Item($item.row, $item.column)
            $after = Get-CellState $cell
            $address = $cell.Address(0, 0)
            if ($fill -or ($item.value -is [string] -and $item.value.StartsWith('='))) {
                if (!$after.formula -or $sheet.Evaluate("ISERROR($address)") -eq $true) {
                    throw "Excel 公式回读失败：$($sheet.Name)!$address"
                }
            } elseif ($after.formula -or [string]$after.value -cne [string]$item.value) {
                throw "Excel 单元格回读失败：$($sheet.Name)!$address"
            }
            if ($item.before.formula -cne $after.formula -or $item.before.value -cne $after.value) {
                $changed++
                if ($examples.Count -lt 10) {
                    $change = '{0}!{1}：{2} → {3}' -f $sheet.Name, $address, (Format-State $item.before), (Format-State $after)
                    $examples.Add($change.Substring(0, [Math]::Min(280, $change.Length)))
                }
            }
        }
        $summaries.Add("已校验 $($cells.Count) 个单元格，变更 $changed 个")
        $summaries.AddRange($examples)
        if ($changed -gt $examples.Count) { $summaries.Add('可打开工作簿副本查看完整变更。') }
    }
    return $summaries.ToArray()
}

$excel = $null
$book = $null
try {
    $job = [IO.File]::ReadAllText($env:EIAGENT_EXCEL_JOB, [Text.Encoding]::UTF8) | ConvertFrom-Json
    Check-Cancel
    try { $excel = New-Object -ComObject Excel.Application }
    catch { throw '找不到可用的 Microsoft Excel 桌面版，请安装并完成首次启动设置' }
    if ($excel.Workbooks.Count -gt 0) {
        $excel = $null
        throw '无法取得独立的 Excel 实例，请关闭 Quillpath 启动的 Excel 副本后重试'
    }
    $excel.Visible = $false
    $excel.DisplayAlerts = $false
    $excel.EnableEvents = $false
    $excel.AskToUpdateLinks = $false
    $excel.AutomationSecurity = 3
    Check-Cancel
    if ($job.source) { $book = $excel.Workbooks.Open([string]$job.source, 0, $true, 5, '', '', $true) }
    else {
        $book = $excel.Workbooks.Add(-4167)
        $book.Worksheets.Item(1).Name = 'Sheet1'
    }
    if ($job.output) {
        $changes = @(Edit-Workbook)
        Check-Cancel
        $book.SaveAs([string]$job.output, 51)
        $result = @{ok = $true; changes = $changes; results = @('Excel 已计算公式并完成单元格回读校验')}
    } else {
        $result = @{ok = $true; text = Read-Workbook}
    }
} catch {
    [Console]::Error.WriteLine($_.ScriptStackTrace)
    $result = @{ok = $false; error = $_.Exception.Message}
} finally {
    if ($book) { try { $book.Close($false) } catch {} }
    if ($excel) { try { $excel.Quit() } catch {} }
    foreach ($object in @($book, $excel)) {
        if ($object) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($object) }
    }
}
$result | ConvertTo-Json -Depth 5 -Compress
