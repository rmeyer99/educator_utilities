// ==UserScript==
// @name         CanvasPeopleProgressSummary
// @namespace    com.highline.canvas
// @version      0.2.3
// @description  Save Time For Teachers
// @include      https://canvas.highline.edu/courses/*/users
// @include      https://highline.instructure.com/courses/*/users
// @author       rchmeyer
// @run-at       document-end
// @require      https://code.jquery.com/jquery-3.5.1.min.js
// @require      https://cdn.datatables.net/1.10.12/js/jquery.dataTables.min.js
// @require      https://cdn.datatables.net/select/1.2.1/js/dataTables.select.min.js
// @require      https://cdn.datatables.net/fixedcolumns/3.3.0/js/dataTables.fixedColumns.min.js
// @require      https://cdnjs.cloudflare.com/ajax/libs/moment.js/2.24.0/moment.min.js
// @require      https://cdn.datatables.net/buttons/1.6.1/js/dataTables.buttons.min.js
// @require      https://cdn.datatables.net/buttons/1.6.1/js/buttons.flash.min.js
// @require      https://cdnjs.cloudflare.com/ajax/libs/jszip/3.1.3/jszip.min.js
// @require      https://cdn.datatables.net/buttons/1.6.1/js/buttons.html5.min.js
// @grant        GM_xmlhttpRequest
// ==/UserScript==

let currentYear = new Date().getFullYear();
let lastYear = currentYear - 1;

(function() {
    'use strict';
    let dt;
    let studentsWithNoPctGrades = [];
    let totalStudents = 0;
    let processedRows = new Set();
    let requestsQueue = [];
    let activeRequests = 0;
    const maxConcurrentRequests = 5; // Limit the number of concurrent requests
    const retryDelay = 1000; // Initial retry delay (1 second)
    const maxRetries = 5;

    const CSRFtoken = function() {
        return decodeURIComponent((document.cookie.match('(^|;) *_csrf_token=([^;]*)') || '')[2])
    }

    function numberWithCommas(x) {
        return x.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    }

    function addRowToTable(data){
        var name = data.user.short_name;
        //console.log(name);
        if (data.course && data.course.submissionsConnection && data.course.submissionsConnection.edges) {
            //console.log(data.course);
            var submissions = data.course.submissionsConnection.edges;
            //console.log(name, submissions.length);
            var addToStudentsWithNoPctGrades = true;
            for (var i = 0; i < submissions.length; i++){
                var submission = submissions[i].submission;
                if (submission.grade && submission.grade.indexOf('%') > -1){
                    let numericGrade = parseFloat(submission.grade.replace('%', ''));

                    addToStudentsWithNoPctGrades = false;

                    let rowData = [
                        name,
                        submission.assignment.name,
                        submission.grade,
                        (new Date(submission.submittedAt)).toLocaleDateString('en-US')
                    ];

                    let rowNode = dt.row.add(rowData).draw().node();

                    if (numericGrade < 80) {
                        $(rowNode).addClass('lowGradeRow');
                    }
                }
            }
            if (addToStudentsWithNoPctGrades) studentsWithNoPctGrades.push(name);
            dt.draw();
        }
    }

    function initializeTable(){
        // Delete all rows and start over
        if (typeof dt !== 'undefined'){
            dt.clear().draw();
        }

        var tableContainer = '<div id="studentStats" class="list_item">' +
            '   <div class="well content-well">' +
            '      <div>' +
            '         <table class="main-content student-stats display compact stripe">' +
            '             <thead>' +
            '               <tr><th>Name</th><th>Assignment</th><th>Percentage</th><th>Submitted</th></tr>' +
            '             </thead>' +
            '             <tbody></tbody>' +
            '         </table>' +
            '      </div>' +
            '   </div>' +
            '</div>';
        $('.v-gutter').prepend(tableContainer);
        dt = $('#studentStats .student-stats').DataTable({
            "stateSave": true,
            "searching": false,
            "paging": false,
            "select": {
                "style": 'os'
            },
            "order": [[ 3, "desc" ]],
            "columns": [
                {name: 'name'},
                {name: 'assignment'},
                {name: 'pct'},
                {name: 'submitted'}
            ],
            "dom": 'lBfrtip',
            "buttons": [{
                extend: 'excel',
                text: 'Export to Excel',
                autoFilter: true,
                messageTop: 'Recent Assignments Summary - ' + new Date().toLocaleDateString(),
                filename: 'Recent Assignments Summary ' + new Date().toISOString().slice(0,10)
            }]
        });
    }

    function getUniqueStudentCount(table) {
        // Use the DataTables API to get all data from the first column
        const studentNames = table.column(0).data().toArray();

        // Use a Set to store only unique names
        const uniqueNames = new Set(studentNames);
        //console.log(uniqueNames);

        // Return the count of unique names
        return uniqueNames.size;
    }

    $('head').append("<link rel=\"stylesheet\" type=\"text/css\" href=\"//cdn.datatables.net/1.10.20/css/jquery.dataTables.min.css\">" +
                     "<link rel=\"stylesheet\" type=\"text/css\" href=\"//cdn.datatables.net/buttons/1.6.1/css/buttons.dataTables.min.css\">" +
                     "<link rel=\"stylesheet\" type=\"text/css\" href=\"//cdn.datatables.net/fixedcolumns/3.3.0/css/fixedColumns.dataTables.min.css\">" +
                     "<style>" +
                     ".dataTables_wrapper { margin: 0 5px 20px 5px; }" +
                     "table.dataTable.stripe tbody tr.odd, table.dataTable.display tbody tr.odd { background-color: #f1f1f1; }" +
                     "table.dataTable thead th, table.dataTable thead td { text-align: left; }" +
                     "table.dataTable thead th:nth-child(n+2), table.dataTable tbody td:nth-child(n+2) { text-align: right; }" +
                     "table.dataTable tbody td { border-right: 1px solid #ddd; }" +
                     "div.dt-buttons { margin-left: 4px; margin-top: 2px; }" +
                     "a.dt-button { padding: 2px 7px; }" +
                     ".content-well .title.normal { text-transform: none; }" +
                     "button.dt-button { line-height: 1em; padding: 0.4em; }" +
                     "#table_loading { line-height: 31px; font-size: 12px; }" +
                     "#noDataFound { left: 4px; position: relative; font-size: 12px; }" +
                     "#noDataFoundList { color: red; }" +
                     "#noDataFound hr { margin: 10px 0; }" +
                     "#totalStudentsWarning { color: blue; font-weight: bold; }" +
                     ".lowGradeRow, .lowGradeRow .sorting_1 { background-color: #ff9898 !important; /* Light red background for emphasis */ }" +
                     "</style>");

    function processQueue() {
        if (requestsQueue.length === 0 || activeRequests >= maxConcurrentRequests) return;

        const { query, retries } = requestsQueue.shift();
        activeRequests++;

        $.ajax({
            url: '/api/graphql',
            type: 'POST',
            data: JSON.stringify(query),
            headers: {
                'content-type': 'application/json',
                accept: 'application/json',
                'X-CSRF-Token': CSRFtoken()
            },
            contentType: 'application/json',
            success: function(data) {
                addRowToTable(data.data);
                activeRequests--;
                processQueue();
            },
            error: function(xhr) {
                activeRequests--;
                if (xhr.status === 403 && retries < maxRetries) {
                    console.warn(`Rate limit hit. Retrying... (${retries + 1}/${maxRetries})`);
                    setTimeout(() => {
                        requestsQueue.push({ query, retries: retries + 1 });
                        processQueue();
                    }, retryDelay * Math.pow(2, retries)); // Exponential backoff
                } else {
                    console.error('Failed after maximum retries:', xhr.responseText);
                }
                processQueue();
            }
        });
    }

    function enqueueRequest(query) {
        requestsQueue.push({ query, retries: 0 });
        processQueue();
    }

    function updateTotalStudents(){
        let numStudents = processedRows.size;
        $('#totalStudents').text(processedRows.size);
        if (numStudents == 48 || numStudents == 49 || numStudents == 50){
            $('#totalStudentsWarning').text(' -- WARNING!! SOME STUDENTS MAY BE EXCLUDED FROM THIS LIST UNTIL YOU SCROLL ALL THE WAY DOWN THE PAGE');
        }
    }

    function processRow(row) {
        var element = $(row).find('td:eq(2) a');
        var studentId = element.attr('data-student_id');
        var classId = element.attr('data-course_id');
        console.log(studentId + ', ' + element.text());
        if (studentId !== '3689451' && //Angie's ID
            studentId !== '101026979' && //Angie's TA's ID (Robin Martin)
            !processedRows.has(studentId)){
            processedRows.add(studentId);
            totalStudents++;
            var query = {
                "operationName": "StudentContextCard",
                "variables": {
                    "courseId": classId,
                    "studentId": studentId
                },
                "query": "query StudentContextCard($courseId: ID!, $studentId: ID!) {\n  course(id: $courseId) {\n    _id\n    name\n    allowFinalGradeOverride\n    permissions {\n      become_user: becomeUser\n      manage_grades: manageGrades\n      send_messages: sendMessages\n      view_all_grades: viewAllGrades\n      view_analytics: viewAnalytics\n      __typename\n    }\n    submissionsConnection(first: 10, orderBy: [{field: gradedAt, direction: descending}], studentIds: [$studentId]) {\n      edges {\n        submission: node {\n          id\n          score\n          grade\n          excused\n          submittedAt\n          user {\n            _id\n            __typename\n          }\n          assignment {\n            name\n            dueAt\n            html_url: htmlUrl\n            points_possible: pointsPossible\n            __typename\n          }\n          __typename\n        }\n        __typename\n      }\n      __typename\n    }\n    __typename\n  }\n  user: legacyNode(type: User, _id: $studentId) {\n    ... on User {\n      _id\n      pronouns\n      short_name: shortName\n      avatar_url: avatarUrl\n      enrollments(courseId: $courseId) {\n        last_activity_at: lastActivityAt\n        state\n        section {\n          name\n          __typename\n        }\n        grades {\n          current_grade: currentGrade\n          current_score: currentScore\n          override_grade: overrideGrade\n          override_score: overrideScore\n          __typename\n        }\n        __typename\n      }\n      analytics: summaryAnalytics(courseId: $courseId) {\n        page_views: pageViews {\n          total\n          max\n          level\n          __typename\n        }\n        participations {\n          total\n          max\n          level\n          __typename\n        }\n        tardiness_breakdown: tardinessBreakdown {\n          late\n          missing\n          on_time: onTime\n          __typename\n        }\n        __typename\n      }\n      __typename\n    }\n    __typename\n  }\n}\n"
            }
            enqueueRequest(query);
        }
        updateTotalStudents();
    }

    function monitorTable() {
        const tableBody = document.querySelector('.roster tbody');
        if (!tableBody) return;

        const observer = new MutationObserver(mutations => {
            //console.log('mutations found');
            mutations.forEach(mutation => {
                //console.log('mutation: ', mutation);
                if (mutation.addedNodes.length > 0) {
                    mutation.addedNodes.forEach(node => {
                        if (node.nodeName === 'TR') {
                            processRow(node);
                        }
                    });
                }
            });
        });

        observer.observe(tableBody, { childList: true, subtree: false });
    }

    setTimeout(function(){
        initializeTable();

        $('#studentStats .student-stats').before('<div id="table_loading"></div><div id="noDataFound"></div>');
        let loadingInterval;
        // Cycle through dots for the loading animation
        let dots = 0;
        loadingInterval = setInterval(function() {
            dots = (dots + 1) % 4; // Cycle from 0 to 3
            $("#table_loading").html("Loading" + ".".repeat(dots));
        }, 500);

        var totalStudents = 0;
        console.log('total rows: ' + $('.roster tbody tr').length);
        // Process existing rows
        $('.roster tbody tr').each(function(){
            processRow(this);
        });

        // Monitor for new rows
        monitorTable();

        $(document).ajaxStop(function() {
            console.log("This is the last element.");
            clearInterval(loadingInterval); // Stop the loading animation
            $("#table_loading").html("Found data for " + getUniqueStudentCount(dt) + " of <span id='totalStudents'></span> students <span id='totalStudentsWarning'></span>")
            updateTotalStudents();
            if (studentsWithNoPctGrades.length > 0) {
                let originalOrder = [...studentsWithNoPctGrades]; // Preserve original order

                function sortNoPctGrades(orderBy) {
                    if (orderBy === "first") {
                        studentsWithNoPctGrades.sort((a, b) => a.split(" ")[0].localeCompare(b.split(" ")[0]));
                    } else if (orderBy === "last") {
                        studentsWithNoPctGrades.sort((a, b) => a.split(" ").slice(-1)[0].localeCompare(b.split(" ").slice(-1)[0]));
                    } else {
                        studentsWithNoPctGrades = [...originalOrder]; // Restore original order
                    }
                    $("#noDataFoundList").html(studentsWithNoPctGrades.join(", "));
                }

                $("#noDataFound").html(
                    `<hr>No percentage grades found for: <span id="noDataFoundList">${studentsWithNoPctGrades.join(", ")}</span>. Sort by
                    <a href="#" id="sortFirst">First Name</a> |
                    <a href="#" id="sortLast">Last Name</a> |
                    <a href="#" id="sortOriginal">Original Order</a><hr>`
                );

                // Add click event listeners for sorting
                $("#sortFirst").click(() => { sortNoPctGrades("first"); return false; });
                $("#sortLast").click(() => { sortNoPctGrades("last"); return false; });
                $("#sortOriginal").click(() => { sortNoPctGrades("original"); return false; });
            }
        });
    }, 5000);
})();
