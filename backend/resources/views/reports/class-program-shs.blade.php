<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>{{ $title }}</title>
    @include('reports.partials.styles')
</head>
<body>
    @if ($isDraft)
        <div class="watermark">DRAFT</div>
    @endif

    @include('reports.partials.header')

    <div class="title">
        <div>{{ $title }}</div>
        <div>{{ $term->name }}, School Year {{ $term->schoolYear->name }}</div>
        @if ($section->track)
            {{-- Track and strand, like "ACADEMIC - Arts, Social Science and Humanities" --}}
            <div>{{ mb_strtoupper($section->track->name) }}@if ($section->strand) - {{ $section->strand }}@endif</div>
        @endif
        <div>{{ mb_strtoupper($section->name) }}</div>
        <div>Class Adviser: <span class="adviser">{{ $adviser ?? '' }}</span></div>
        @if ($coAdviser ?? null)
            <div>Co-Adviser: <span class="adviser">{{ $coAdviser }}</span></div>
        @endif
    </div>

    <table class="grid">
        <thead>
            <tr>
                <th width="13%">TIME</th>
                <th width="7%">NO. OF MINUTES</th>
                @foreach ($weekly['days'] as $day)
                    <th>{{ mb_strtoupper($day['name']) }}</th>
                @endforeach
            </tr>
        </thead>
        <tbody>
            @foreach ($weekly['rows'] as $row)
                @if ($row['async_banner'] ?? false)
                    <tr><td class="break" colspan="{{ 2 + count($weekly['days']) }}">ASYNCHRONOUS SESSION</td></tr>
                @endif
                <tr>
                    <td>{{ $row['time'] }}</td>
                    <td>{{ $row['minutes'] }}</td>
                    @if ($row['wide_break'] !== null)
                        <td class="break" colspan="5">{{ $row['wide_break'] }}</td>
                    @else
                        @foreach ($weekly['days'] as $day)
                            @continue(in_array($day['day'], $row['covered'] ?? [], true))
                            @php $span = $row['spans'][$day['day']] ?? 1; @endphp
                            @if (isset($row['breaks'][$day['day']]))
                                <td class="break" rowspan="{{ $span }}">{{ $row['breaks'][$day['day']] }}</td>
                            @else
                                <td rowspan="{{ $span }}">
                                    @if ($row['cells'][$day['day']])
                                        <span class="class-line class-section">{{ $row['cells'][$day['day']]['subject'] }}</span>
                                        <span class="class-line">{{ $row['cells'][$day['day']]['teacher'] }}</span>
                                        @if ($row['cells'][$day['day']]['room'])
                                            <span class="class-line">{{ $row['cells'][$day['day']]['room'] }}</span>
                                        @endif
                                    @endif
                                </td>
                            @endif
                        @endforeach
                    @endif
                </tr>
            @endforeach
            <tr>
                <td class="total">Total minutes/ hours per day</td>
                <td class="total">{{ $weekly['block_total'] ?? '' }}</td>
                @foreach ($weekly['days'] as $day)
                    <td class="total">{{ $weekly['totals'][$day['day']] }}</td>
                @endforeach
            </tr>
            {{-- The hours of each session and the DepEd orders, under the table as on the school's form. --}}
            <tr>
                <td class="session-note" colspan="2">@if ($weekly['sessions']['face_to_face'] ?? null){{ $weekly['sessions']['face_to_face'] }} - Face to Face @endif</td>
                <td class="session-note" colspan="2">@if ($weekly['sessions']['async'] ?? null){{ $weekly['sessions']['async'] }} - Asynchronous Session @endif</td>
                <td class="session-note note" colspan="{{ count($weekly['days']) - 2 }}">{{ $settings?->reference_note }}</td>
            </tr>
        </tbody>
    </table>

    @unless ($isPublic ?? false)
        @include('reports.partials.signatures')
    @endunless

    @include('reports.partials.footer')
</body>
</html>
