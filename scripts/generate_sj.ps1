param(
    [int]$Days = 180
)

$date = Get-Date -Format yyyy-MM-dd
Write-Host "Generando San Juan desde $date hacia atrás $Days días…"
python data_processor.py --date $date --days $Days --source san-juan --output both