/* Lightweight, dependency-free Markdown renderer for local study docs. */
(function () {
  function esc(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function inline(s) {
    if (!s) return '';
    var codes = [];
    // protect inline code spans
    s = String(s).replace(/`([^`]+)`/g, function (_, code) {
      codes.push('<code>' + esc(code) + '</code>');
      return '\u0000C' + (codes.length - 1) + '\u0000';
    });
    // images
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, function (_, alt, src) {
      if (/^\s*javascript:/i.test(src)) return esc(alt);
      return '<img class="md-img" src="' + esc(src) + '" alt="' + esc(alt) + '" loading="lazy" onclick="window.__previewImg && window.__previewImg(this.src)">';
    });
    // links
    s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, function (_, text, href) {
      href = href.trim();
      if (/^https?:\/\//i.test(href)) {
        return '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + text + '</a>';
      }
      // local chapter markdown links -> internal jump
      var m = href.match(/ch(\d\d)_/);
      if (m) {
        return '<a href="#note/ch' + m[1] + '" data-internal-note="ch' + m[1] + '">' + text + '</a>';
      }
      return '<span class="md-local-ref" title="本地资料文件">' + text + '</span>';
    });
    // bold
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    // italics (avoid list markers)
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    // restore inline code
    s = s.replace(/\u0000C(\d+)\u0000/g, function (_, i) { return codes[Number(i)]; });
    return s;
  }

  function render(md) {
    if (!md) return '';
    // normalize CRLF
    var lines = String(md).replace(/\r\n?/g, '\n').split('\n');
    var out = [];
    var h2Count = 0;
    var i = 0;

    function isTableSep(line) {
      return /^\s*\|?[\s:\-|]+\|?\s*$/.test(line) && line.indexOf('-') !== -1;
    }
    function splitRow(line) {
      var t = line.trim();
      if (t.startsWith('|')) t = t.slice(1);
      if (t.endsWith('|')) t = t.slice(0, -1);
      return t.split('|').map(function (x) { return x.trim(); });
    }

    while (i < lines.length) {
      var line = lines[i];
      var trimmed = line.trim();

      if (trimmed === '') { i++; continue; }

      // fenced code block
      if (trimmed.startsWith('```')) {
        var buf = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          buf.push(lines[i]);
          i++;
        }
        i++;
        out.push('<pre class="md-pre"><code>' + esc(buf.join('\n')) + '</code></pre>');
        continue;
      }

      // heading
      var hm = line.match(/^(#{1,4})\s+(.*)$/);
      if (hm) {
        var lvl = hm[1].length;
        var text = hm[2].trim();
        var extra = '';
        if (lvl === 2) {
          extra = ' data-h2idx="' + h2Count + '"';
          h2Count++;
        }
        out.push('<h' + lvl + ' class="md-h' + lvl + '"' + extra + '>' + inline(text) + '</h' + lvl + '>');
        i++;
        continue;
      }

      // hr
      if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) {
        out.push('<hr class="md-hr">');
        i++;
        continue;
      }

      // table
      if (line.indexOf('|') !== -1 && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        var heads = splitRow(line);
        i += 2;
        var rows = [];
        while (i < lines.length && lines[i].indexOf('|') !== -1 && lines[i].trim() !== '') {
          rows.push(splitRow(lines[i]));
          i++;
        }
        var thtml = '<div class="table-wrap"><table class="md-table"><thead><tr>';
        heads.forEach(function (h) { thtml += '<th>' + inline(h) + '</th>'; });
        thtml += '</tr></thead><tbody>';
        rows.forEach(function (r) {
          thtml += '<tr>';
          for (var c = 0; c < heads.length; c++) {
            thtml += '<td>' + inline(r[c] || '') + '</td>';
          }
          thtml += '</tr>';
        });
        thtml += '</tbody></table></div>';
        out.push(thtml);
        continue;
      }

      // blockquote
      if (trimmed.startsWith('>')) {
        var qb = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          qb.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        var qtext = qb.join('<br>');
        var cls = /答案/.test(qtext) ? ' class="md-quote answer-block"' : ' class="md-quote"';
        out.push('<blockquote' + cls + '>' + inline(qb.join('\n')).replace(/\n/g, '<br>') + '</blockquote>');
        continue;
      }

      // unordered list (support 2-level nesting by leading spaces)
      if (/^\s*[-*]\s+/.test(line)) {
        var items = [];
        while (i < lines.length) {
          var lm = lines[i].match(/^(\s*)[-*]\s+(.*)$/);
          if (!lm) break;
          items.push({ indent: lm[1].replace(/\t/g, '  ').length, text: lm[2] });
          i++;
        }
        out.push(renderList(items, 0, items[0].indent, 'ul'));
        continue;
      }

      // ordered list
      if (/^\s*\d+\.\s+/.test(line)) {
        var oi = [];
        while (i < lines.length) {
          var om = lines[i].match(/^(\s*)\d+\.\s+(.*)$/);
          if (!om) break;
          oi.push({ indent: om[1].length, text: om[2] });
          i++;
        }
        out.push(renderList(oi, 0, oi[0].indent, 'ol'));
        continue;
      }

      // plain paragraph (merge consecutive non-special lines)
      var pbuf = [trimmed];
      i++;
      while (i < lines.length && lines[i].trim() !== '' &&
        !/^(#{1,4}\s|>|```|\s*[-*]\s|\s*\d+\.\s|\s*---\s*$)/.test(lines[i]) &&
        lines[i].indexOf('|') === -1) {
        pbuf.push(lines[i].trim());
        i++;
      }
      out.push('<p class="md-p">' + inline(pbuf.join(' ')) + '</p>');
    }
    return out.join('\n');
  }

  function renderList(items, start, baseIndent, tag) {
    var html = '<' + tag + ' class="md-list">';
    var i = start;
    while (i < items.length) {
      if (items[i].indent < baseIndent) break;
      if (items[i].indent > baseIndent) {
        // nested list attaches to previous item
        var subTag = tag;
        var openMatch = html.lastIndexOf('</li>');
        var sub = collectSub(items, i, items[i].indent);
        html = html.slice(0, openMatch) + renderList(sub.list, 0, sub.list[0].indent, subTag) + '</li>' + html.slice(openMatch + 5);
        i = sub.next;
        continue;
      }
      html += '<li>' + inline(items[i].text) + '</li>';
      i++;
    }
    html += '</' + tag + '>';
    return html;
  }

  function collectSub(items, start, indent) {
    var res = [];
    var i = start;
    while (i < items.length && items[i].indent >= indent) {
      res.push(items[i]);
      i++;
    }
    return { list: res, next: i };
  }

  window.GKMarkdown = { render: render, inline: inline, esc: esc };
})();
